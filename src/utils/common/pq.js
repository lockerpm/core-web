// Post-quantum phase 4: move shares and emergency access to the PQ key pair.
// Plan: core-js/docs/post-quantum/README.md#phase-4-move-shares-and-emergency-access-to-pq
import cloneDeep from 'lodash/cloneDeep';

import cipherServices from '../../services/cipher';
import folderServices from '../../services/folder';
import sharingServices from '../../services/sharing';
import emergencyAccessServices from '../../services/emergency-access';
import commonServices from '../../services/common';

import global from '../../config/global';

import common from '.';

import { AsymmetricKeyType } from '../../core-js/src/enums/asymmetricKeyType';
import { AsymmetricPublicKey } from '../../core-js/src/models/domain/asymmetricPublicKey';

// Prod test gate for post-quantum keys until there is a feature flag: only accounts with
// exactly this kdf_version create a key pair, and only they see the phase 4 warnings and
// dialogs. Never `>=`: real KDF versions continue from 3.
// See core-js/docs/post-quantum/README.md#testing-on-prod
const PQ_KEY_TEST_KDF_VERSION = 2;

// EncryptionType 7: ML-KEM-768 + ECDH P-384
const PQ_KEY_TYPE = 7;

// Choices of the shared "no PQ key" dialog
const NO_PQ_CHOICES = {
  SKIP: 'skip', // don't share with them (default)
  CLONE: 'clone', // share a clone with them only
  RSA: 'rsa', // share now with RSA, rotate later
  DISMISS: 'dismiss' // new group member notification only: close it without adding them
};

// How many times a rotation is retried after a 409 (members changed, item edited meanwhile)
const ROTATE_MAX_ATTEMPTS = 3;

// Same rule as the backend's `key_type`: null without a key, the number before the first '.',
// and 3 (RSA-OAEP-SHA256) for the old format with no header.
const getKeyType = (encKey) => {
  if (!encKey) {
    return null;
  }
  const match = /^(\d+)\./.exec(encKey);
  return match ? Number(match[1]) : 3;
};

// A copy wrapped with anything but the PQ key. `key_type` null (no key yet) is not one.
const holdsRsaCopy = (keyType) => {
  return keyType !== null && keyType !== undefined && keyType !== PQ_KEY_TYPE;
};

const isRsaWrappedKey = (encKey) => holdsRsaCopy(getKeyType(encKey));

const hasPqKeyPair = async () => {
  try {
    const publicKey = await global.jsCore.cryptoService.getPublicKey(AsymmetricKeyType.MlKem768P384);
    return publicKey != null;
  } catch (error) {
    return false;
  }
};

const isPqKeyTestAccount = async () => {
  try {
    const kdfVersion = await global.jsCore.userService.getKdfVersion();
    return kdfVersion === PQ_KEY_TEST_KDF_VERSION;
  } catch (error) {
    return false;
  }
};

// The phase 4 warnings and the "no PQ key" dialog are shown only to test accounts that already
// have a PQ key. Everyone else keeps the silent RSA fallback of phase 3.
const isPqWarningEnabled = async () => {
  return (await isPqKeyTestAccount()) && (await hasPqKeyPair());
};

// The owner's own copy of each share key, as stored after sync: { [organizationId]: keyType }.
// The server also reports it as the owner's row in `my_share`, if it sends one.
const getOwnShareKeyTypes = async () => {
  const encOrgKeys = await global.jsCore.storageService.get('encOrgKeys') || {};
  const result = {};
  Object.keys(encOrgKeys).forEach((orgId) => {
    result[orgId] = getKeyType(encOrgKeys[orgId]);
  });
  return result;
};

const isOwnerRow = (member) => {
  const userEmail = global.store.getState().auth.userInfo?.email;
  return member?.role === 'owner' || (!!userEmail && member?.email === userEmail);
};

const groupMemberEmail = (member) => member?.email || member?.username || null;

// Everyone holding an RSA copy of a share's key, from `GET /sharing/my_share`: `key_type` on
// each member and group member, and `owner_key_type` for the owner's own copy. `ownKeyType`, the
// owner's copy read locally (getOwnShareKeyTypes), is used only if the server sends neither.
const getShareRsaHolders = (share, ownKeyType = null) => {
  const holders = [];
  let ownerListed = false;
  (share?.members || []).forEach((member) => {
    if (isOwnerRow(member)) {
      ownerListed = true;
    }
    if (holdsRsaCopy(member.key_type)) {
      holders.push({
        type: isOwnerRow(member) ? 'owner' : 'member',
        id: member.id,
        email: member.email
      });
    }
  });
  (share?.groups || []).forEach((group) => {
    (group.members || []).forEach((member) => {
      if (holdsRsaCopy(member.key_type)) {
        holders.push({
          type: 'group_member',
          groupId: group.id,
          groupName: group.name,
          email: groupMemberEmail(member)
        });
      }
    });
  });
  const ownerKeyType = share && 'owner_key_type' in share ? share.owner_key_type : ownKeyType;
  if (!ownerListed && holdsRsaCopy(ownerKeyType)) {
    holders.push({ type: 'owner', email: global.store.getState().auth.userInfo?.email });
  }
  return holders;
};

// Only shares that are shared with someone count: My Shares lists no others (isCipherShared).
const isShareUnsafe = (share, ownKeyType = null) => {
  const isShared = (share?.members || []).length > 0 || (share?.groups || []).length > 0;
  return isShared && getShareRsaHolders(share, ownKeyType).length > 0;
};

// Group members left out because they had no PQ key ("don't share"): the group is shared, but
// they hold no key. Enterprise members always have an account, so a null key means left out.
// `key_type` must be present and null: a missing field says nothing.
const getWaitingGroupMembers = (share) => {
  const waiting = [];
  (share?.groups || []).forEach((group) => {
    (group.members || []).forEach((member) => {
      if (member.key_type === null && groupMemberEmail(member)) {
        waiting.push({ groupId: group.id, groupName: group.name, email: groupMemberEmail(member) });
      }
    });
  });
  return waiting;
};

// `GET /sharing/public_key` for each email, in parallel: { [email]: response }
const getPublicKeys = async (emails) => {
  const unique = [...new Set(emails.filter(Boolean))];
  const responses = await Promise.all(
    unique.map((email) => sharingServices.get_public_key({ email }))
  );
  const result = {};
  unique.forEach((email, index) => {
    result[email] = responses[index];
  });
  return result;
};

// People in a pending share (`members` / `groups` built by ShareMembers) who would get an RSA
// copy: they have a key pair but no PQ key. Members with no key yet don't count.
const getRsaRecipients = (members = [], groups = []) => {
  const people = [];
  members.forEach((member) => {
    if (isRsaWrappedKey(member.key)) {
      people.push({ email: member.username, member });
    }
  });
  groups.forEach((group) => {
    (group.members || []).forEach((member) => {
      if (isRsaWrappedKey(member.key)) {
        people.push({ email: member.username, groupId: group.id, member });
      }
    });
  });
  return people;
};

// "Don't share with them": drop individual members, and send group members without a key so the
// group is shared but they wait for a PQ key (shown in My Shares).
const withoutRsaRecipients = (members = [], groups = []) => {
  return {
    members: members.filter((member) => !isRsaWrappedKey(member.key)),
    groups: groups.map((group) => ({
      ...group,
      members: (group.members || []).map((member) => (
        isRsaWrappedKey(member.key) ? { ...member, key: null } : member
      ))
    }))
  };
};

const getCiphersOfCollection = (collectionId) => {
  return (global.store.getState().cipher.allCiphers || [])
    .filter((c) => c.collectionIds?.[0] === collectionId);
};

// The clone has no attachments: copying them is out of scope (the dialog says so).
const makeCloneView = (cipher, folderId = null) => {
  const clone = cloneDeep(cipher);
  clone.id = null;
  clone.organizationId = null;
  clone.collectionIds = [];
  clone.folderId = folderId;
  clone.attachments = [];
  clone.revisionDate = null;
  return clone;
};

const createPersonalClone = async (cipher, folderId = null) => {
  const clone = makeCloneView(cipher, folderId);
  const personalKey = await global.jsCore.cryptoService.getEncKey();
  const { data } = await common.getEncCipherForRequest(clone, {
    noCheck: true,
    encKey: personalKey
  });
  const password = clone.login?.password;
  const score = password ? common.getPasswordStrength(password).score : undefined;
  const response = await cipherServices.create({ ...data, collectionIds: [], score });
  clone.id = response.id;
  return clone;
};

// Members of a clone, each with an RSA copy (or PQ) of the clone's new share key
const makeCloneMembers = async (people, shareKey, publicKeys) => {
  return Promise.all(people.map(async (person) => ({
    username: person.email,
    key: await common.clientGenerateMemberKey(publicKeys[person.email], shareKey),
    role: person.member?.role || global.constants.PERMISSION_ROLE.MEMBER,
    hide_passwords: !!person.member?.hide_passwords
  })));
};

// "Clone": copy the item and share only the copy with `people` ([{ email, member? }]).
// Later edits to the original stay safe, because the two items are separate.
const cloneCipherAndShare = async (cipher, people) => {
  if (!people.length) {
    return;
  }
  const publicKeys = await getPublicKeys(people.map((p) => p.email));
  const clone = await createPersonalClone(cipher);
  const [encShareKey, shareKey] = await global.jsCore.cryptoService.makeShareKey();
  const { data } = await common.getEncCipherForRequest(clone, {
    noCheck: true,
    encKey: shareKey
  });
  await sharingServices.share({
    sharing_key: encShareKey.encryptedString,
    cipher: { id: clone.id, ...data },
    members: await makeCloneMembers(people, shareKey, publicKeys),
    groups: []
  });
};

// "Clone" for a folder: a new folder with a copy of every item, shared with `people` only.
const cloneFolderAndShare = async (folder, ciphers, people) => {
  if (!people.length) {
    return;
  }
  const publicKeys = await getPublicKeys(people.map((p) => p.email));
  const folderPayload = await common.getEncFolderForRequest({ name: folder.name });
  const newFolder = await folderServices.create(folderPayload);
  const clones = [];
  for (const cipher of ciphers) {
    clones.push(await createPersonalClone(cipher, newFolder.id));
  }
  const [encShareKey, shareKey] = await global.jsCore.cryptoService.makeShareKey();
  const folderName = await global.jsCore.cryptoService.encrypt(folder.name, shareKey);
  const encCiphers = await Promise.all(clones.map(async (clone) => {
    const { data } = await common.getEncCipherForRequest(clone, {
      noCheck: true,
      encKey: shareKey
    });
    return { id: clone.id, ...data };
  }));
  await sharingServices.update_sharing({
    sharing_key: encShareKey.encryptedString,
    folder: {
      id: newFolder.id,
      name: folderName.encryptedString,
      ciphers: encCiphers
    },
    members: await makeCloneMembers(people, shareKey, publicKeys)
  });
};

// Clones whatever a share holds: an item, or a shared folder item by item.
const cloneShareAndShare = async (organizationId, people) => {
  const state = global.store.getState();
  const collection = (state.collection.allCollections || []).find(
    (c) => c.organizationId === organizationId
  );
  if (collection) {
    await cloneFolderAndShare(collection, getCiphersOfCollection(collection.id), people);
    return;
  }
  const cipher = (state.cipher.allCiphers || []).find(
    (c) => c.organizationId === organizationId && !c.collectionIds?.length
  );
  if (!cipher) {
    throw new Error('Shared item not found');
  }
  await cloneCipherAndShare(cipher, people);
};

const isConflict = (error) => error?.response?.status === 409;

const findShare = (organizationId) => {
  return (global.store.getState().share.myShares || []).find((s) => s.id === organizationId) || null;
};

// Who holds a key of a share now, and whether each has a PQ key.
// Returns { members, groups, unready } where `unready` lists those who block a rotation.
const getRotationReadiness = async (share) => {
  const holders = (share.members || [])
    .filter((m) => !isOwnerRow(m))
    .filter((m) => m.key_type !== null && m.key_type !== undefined);
  const groupHolders = [];
  (share.groups || []).forEach((group) => {
    (group.members || []).forEach((member) => {
      if (member.key_type !== null && member.key_type !== undefined && groupMemberEmail(member)) {
        groupHolders.push({ group, member, email: groupMemberEmail(member) });
      }
    });
  });

  const publicKeys = await getPublicKeys([
    ...holders.map((m) => m.email),
    ...groupHolders.map((g) => g.email)
  ]);

  const members = holders.map((m) => ({
    id: m.id,
    email: m.email,
    pqPublicKey: publicKeys[m.email]?.pq_public_key || null
  }));
  const groups = {};
  groupHolders.forEach(({ group, email }) => {
    groups[group.id] = groups[group.id] || { id: group.id, name: group.name, members: [] };
    groups[group.id].members.push({ email, pqPublicKey: publicKeys[email]?.pq_public_key || null });
  });

  const unready = [
    ...members.filter((m) => !m.pqPublicKey).map((m) => ({ type: 'member', id: m.id, email: m.email })),
    ...Object.values(groups).flatMap((g) => g.members
      .filter((m) => !m.pqPublicKey)
      .map((m) => ({ type: 'group_member', groupId: g.id, groupName: g.name, email: m.email })))
  ];
  return { members, groups: Object.values(groups), unready };
};

// Stop sharing a whole group, as the share form does. The item is sent encrypted with the
// personal key in case the share ends.
const stopSharingGroup = async (organizationId, groupId) => {
  const state = global.store.getState();
  const cipher = (state.cipher.allCiphers || []).find(
    (c) => c.organizationId === organizationId && !c.collectionIds?.length
  );
  const personalKey = await global.jsCore.cryptoService.getEncKey();
  const { data } = await common.getEncCipherForRequest(cipher, {
    noCheck: true,
    encKey: personalKey
  });
  await sharingServices.stop_sharing_group(organizationId, groupId, {
    folder: null,
    cipher: { ...data, id: cipher.id }
  });
};

// Re-encrypts what the share holds with the new key. Each cipher carries its
// lastKnownRevisionDate (from CipherRequest), so a member's recent edit is never overwritten.
const encryptShareContent = async (organizationId, shareKey) => {
  const state = global.store.getState();
  const collection = (state.collection.allCollections || []).find(
    (c) => c.organizationId === organizationId
  );
  if (collection) {
    const name = await global.jsCore.cryptoService.encrypt(collection.name, shareKey);
    const ciphers = await Promise.all(getCiphersOfCollection(collection.id).map(async (cipher) => {
      const { data } = await common.getEncCipherForRequest(cipher, {
        noCheck: true,
        encKey: shareKey
      });
      return { id: cipher.id, ...data };
    }));
    return { folder: { id: collection.id, name: name.encryptedString, ciphers } };
  }
  const cipher = (state.cipher.allCiphers || []).find(
    (c) => c.organizationId === organizationId && !c.collectionIds?.length
  );
  if (!cipher) {
    throw new Error('Shared item not found');
  }
  const { data } = await common.getEncCipherForRequest(cipher, {
    noCheck: true,
    encKey: shareKey
  });
  return { cipher: { id: cipher.id, ...data } };
};

// One attempt: read the share as it is now, make a new key and send it.
const rotateShareKeyOnce = async (organizationId, { removeUnready = false } = {}) => {
  const share = findShare(organizationId);
  if (!share) {
    throw new Error('Share not found');
  }
  let readiness = await getRotationReadiness(share);
  if (readiness.unready.length > 0 && !removeUnready) {
    return { rotated: false, unready: readiness.unready };
  }

  // A group can only be removed as a whole, and rotate_key only removes members: stop sharing
  // those groups first, then read the share again.
  const groupsToRemove = [...new Set(readiness.unready.filter((u) => u.type === 'group_member').map((u) => u.groupId))];
  if (groupsToRemove.length > 0) {
    for (const groupId of groupsToRemove) {
      await stopSharingGroup(organizationId, groupId);
    }
    await common.getMyShares();
    const refreshed = findShare(organizationId);
    if (!refreshed) {
      return { rotated: false, unready: [], ended: true };
    }
    readiness = await getRotationReadiness(refreshed);
  }

  const removeMembers = readiness.unready.filter((u) => u.type === 'member').map((u) => u.id);
  if (readiness.unready.some((u) => u.type === 'group_member')) {
    // Someone joined a group meanwhile: let the caller retry.
    const error = new Error('members_changed');
    error.response = { status: 409, data: { code: 'members_changed' } };
    throw error;
  }

  const recipients = [
    ...readiness.members
      .filter((m) => m.pqPublicKey)
      .map((m) => ({ id: { memberId: m.id }, pqPublicKey: m.pqPublicKey })),
    ...readiness.groups.flatMap((g) => g.members.map((m) => ({
      id: { groupId: g.id, email: m.email },
      pqPublicKey: m.pqPublicKey
    })))
  ];
  const { encShareKey, shareKey, memberKeys } = await global.jsCore.cryptoService.makeRotatedShareKey(recipients);

  const members = [];
  const groups = {};
  memberKeys.forEach(({ id, key }) => {
    if (id.memberId) {
      members.push({ id: id.memberId, key: key.encryptedString });
    } else {
      groups[id.groupId] = groups[id.groupId] || { id: id.groupId, members: [] };
      groups[id.groupId].members.push({ username: id.email, key: key.encryptedString });
    }
  });

  const content = await encryptShareContent(organizationId, shareKey);
  await sharingServices.rotate_key(organizationId, {
    sharing_key: encShareKey.encryptedString,
    ...content,
    members,
    groups: Object.values(groups),
    remove_members: removeMembers
  });
  return { rotated: true, unready: [] };
};

// Rotates a share key in place (README "Rotating a share key"). Syncs first so the client has
// the latest items, and again on 409. Does not sync afterwards: call `finishRotation` once, at
// the end of a batch, so the new key is loaded.
// Returns { rotated, unready }: `unready` lists members without a PQ key when not removing them.
const rotateShareKey = async (organizationId, options = {}) => {
  const { skipInitialSync = false } = options;
  if (!skipInitialSync) {
    await commonServices.sync_data(false);
    await common.getMyShares();
  }
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await rotateShareKeyOnce(organizationId, options);
    } catch (error) {
      if (!isConflict(error) || attempt >= ROTATE_MAX_ATTEMPTS) {
        throw error;
      }
      await commonServices.sync_data(false);
      await common.getMyShares();
    }
  }
};

const finishRotation = async () => {
  await commonServices.sync_data(false);
  await common.getMyShares();
};

// My Shares "Add" for group members left out because they had no PQ key: adds those who have
// one now. Returns { added, waiting } (emails).
const addWaitingGroupMembers = async (organizationId) => {
  const share = findShare(organizationId);
  const waiting = share ? getWaitingGroupMembers(share) : [];
  if (!waiting.length) {
    return { added: [], waiting: [] };
  }
  const orgKey = await global.jsCore.cryptoService.getOrgKey(organizationId);
  if (!orgKey) {
    throw new Error('Share key unavailable');
  }
  const publicKeys = await getPublicKeys(waiting.map((w) => w.email));
  const ready = waiting.filter((w) => publicKeys[w.email]?.pq_public_key);
  const byGroup = {};
  ready.forEach((w) => {
    byGroup[w.groupId] = byGroup[w.groupId] || [];
    byGroup[w.groupId].push(w.email);
  });
  for (const groupId of Object.keys(byGroup)) {
    const members = await Promise.all(byGroup[groupId].map(async (email) => ({
      username: email,
      key: await common.clientGenerateMemberKey(publicKeys[email], orgKey)
    })));
    await sharingServices.add_sharing_group(organizationId, groupId, { members });
  }
  if (ready.length > 0) {
    await common.getMyShares();
  }
  return {
    added: ready.map((w) => w.email),
    waiting: waiting.filter((w) => !publicKeys[w.email]?.pq_public_key).map((w) => w.email)
  };
};

// Trusted emergency contacts with the phase 4 fields the screen needs: `pq_unsafe` when the
// stored key is not PQ (`key_type`), and `pq_ready` when the grantee has a PQ key now, so the
// key can be re-wrapped. Unchanged when the gate is off.
const annotateTrustedContacts = async (contacts = []) => {
  if (!(await isPqWarningEnabled())) {
    return contacts;
  }
  return Promise.all(contacts.map(async (contact) => {
    const unsafe = holdsRsaCopy(contact.key_type);
    if (!unsafe) {
      return { ...contact, pq_unsafe: false, pq_ready: false };
    }
    let ready = false;
    try {
      const response = await emergencyAccessServices.get_public_key(contact.id);
      ready = !!response?.pq_public_key;
    } catch (error) {
      ready = false;
    }
    return { ...contact, pq_unsafe: true, pq_ready: ready };
  }));
};

const isRecoveryInProgress = (contact) => {
  return [
    global.constants.STATUS.RECOVERY_INITIATED,
    global.constants.STATUS.RECOVERY_APPROVED
  ].includes(contact?.status);
};

// Wraps the grantor's own key again with the grantee's PQ key. Status and wait time stay;
// the grantee does nothing. Only a re-wrap: rotating the key itself is phase 5.
const rewrapEmergencyAccessKey = async (contactId) => {
  const response = await emergencyAccessServices.get_public_key(contactId);
  if (!response?.pq_public_key) {
    throw new Error('The contact has no post-quantum key yet');
  }
  const encKey = await global.jsCore.cryptoService.getEncKey();
  const key = await global.jsCore.cryptoService.encryptToPublicKey(
    encKey.key,
    AsymmetricPublicKey.fromB64(AsymmetricKeyType.MlKem768P384, response.pq_public_key)
  );
  await emergencyAccessServices.update_key(contactId, { key: key.encryptedString });
};

// Display name of a share: its item, or its shared folder
const getShareName = (organizationId) => {
  const state = global.store.getState();
  const collection = (state.collection.allCollections || []).find(
    (c) => c.organizationId === organizationId
  );
  if (collection) {
    return collection.name;
  }
  const cipher = (state.cipher.allCiphers || []).find(
    (c) => c.organizationId === organizationId && !c.collectionIds?.length
  );
  return cipher?.name || organizationId;
};

export default {
  PQ_KEY_TEST_KDF_VERSION,
  PQ_KEY_TYPE,
  NO_PQ_CHOICES,
  getKeyType,
  holdsRsaCopy,
  isRsaWrappedKey,
  isPqWarningEnabled,
  getOwnShareKeyTypes,
  getShareRsaHolders,
  isShareUnsafe,
  getWaitingGroupMembers,
  getPublicKeys,
  getRsaRecipients,
  withoutRsaRecipients,
  cloneCipherAndShare,
  cloneFolderAndShare,
  cloneShareAndShare,
  getRotationReadiness,
  rotateShareKey,
  finishRotation,
  addWaitingGroupMembers,
  getShareName,
  annotateTrustedContacts,
  isRecoveryInProgress,
  rewrapEmergencyAccessKey
};
