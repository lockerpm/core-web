// Writes to a share made from a device that may hold a stale share key.
// See core-js/docs/post-quantum/README.md#stale-share-keys
//
// The server answers 409 when the share key was rotated since this device last synced
// (`share_key_changed`), or when the item changed on the server meanwhile (`revision_conflict`).
// Syncing loads the new key and the server's copy, so the write can be encrypted again and resent.
import isEqual from 'lodash/isEqual';
import { Trans } from 'react-i18next';

import commonServices from '../../services/common';

import global from '../../config/global';

import common from '.';

const CONFLICT_CODES = ['share_key_changed', 'revision_conflict'];

const isShareConflict = (error) => error?.response?.status === 409
  && CONFLICT_CODES.includes(error?.response?.data?.code);

// Several writes can fail at once (moving many items): they share one sync.
let pendingSync = null;
const syncOnce = () => {
  if (!pendingSync) {
    pendingSync = commonServices.sync_data(false).finally(() => {
      pendingSync = null;
    });
  }
  return pendingSync;
};

// What the user sees and edits. A rotation re-encrypts an item but never changes this.
const getContent = (cipher) => JSON.parse(JSON.stringify({
  form: common.convertCipherToForm(cipher),
  favorite: !!cipher?.favorite,
  attachments: (cipher?.attachments || []).map((a) => [a.id, a.fileName]),
  passwordHistory: (cipher?.passwordHistory || []).map((p) => p.password)
}));

const itemChangedError = () => ({
  message: <Trans i18nKey='notification.error.message.item_changed' />
});

// Calls `send(base)`, which must encrypt and send the write, and on a share conflict syncs and
// calls it once more. `send` must encrypt again on every call, so the retry uses the new key.
// For an edit, pass `original`, the item as the user opened it. `send` first gets `original`, and
// on retry the server's current copy, to build the request on (its revision date, attachments).
// The retry only happens if that copy has the same content: otherwise someone else edited the
// item, and this throws so the user's edit doesn't overwrite theirs.
const sendToShare = async (send, { original } = {}) => {
  try {
    return await send(original);
  } catch (error) {
    if (!isShareConflict(error)) {
      throw error;
    }
  }
  await syncOnce();
  if (!original) {
    return await send();
  }
  const latest = (global.store.getState().cipher.allCiphers || []).find((c) => c.id === original.id);
  if (!latest || !isEqual(getContent(latest), getContent(original))) {
    throw itemChangedError();
  }
  return await send(latest);
};

export default {
  sendToShare
};
