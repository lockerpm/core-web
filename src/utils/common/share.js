import { Utils } from "../../core-js/src/misc/utils";

import global from "../../config/global";

const isExpired = (send) => {
  const expired = send.expirationDate && send.expirationDate <= new Date()
  const maxAccessReached =
    send.maxAccessCount && send.accessCount >= send.maxAccessCount
  return expired || maxAccessReached
}

const getPublicShareUrl = (send) => {
  const accessId = send.accessId;
  const key = Utils.fromBufferToUrlB64(send.key)
  return `${window.location.origin}/quick-shares/${accessId}#${encodeURIComponent(
    key
  )}`
}

// Post-quantum phase 3: every key wrapped for another user goes through here, so it uses
// their post-quantum key when they have one and RSA otherwise.
// `response` is a server public key lookup (`/sharing/public_key`, emergency access, group
// members): `{ public_key, pq_public_key }`. Returns null when the user has no key pair yet
// (not registered); callers then send the member without a key, as before.
async function encryptKeyToRecipient (key, response) {
  const encKey = await global.jsCore.cryptoService.encryptToRecipient(key, {
    publicKey: response?.public_key || null,
    pqPublicKey: response?.pq_public_key || null
  })
  return encKey?.encryptedString || null
}

// Wraps the current user's symmetric key for an emergency contact.
async function generateAccessKey (response) {
  const encKey = await global.jsCore.cryptoService.getEncKey()
  return encryptKeyToRecipient(encKey.key, response)
}

// Wraps a share's org key for a member.
const clientGenerateMemberKey = async (response, orgKey) => {
  return encryptKeyToRecipient(orgKey.key, response)
}

export default {
  isExpired,
  getPublicShareUrl,
  generateAccessKey,
  clientGenerateMemberKey
}