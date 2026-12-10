import userServices from "../../services/user";
import commonServices from "../../services/common";
import coreServices from "../../services/core";

import global from "../../config/global";

import common from ".";
import storeActions from "../../store/actions";

import { AsymmetricKeyType } from "../../core-js/src/enums/asymmetricKeyType";

// Prod test gate for post-quantum keys until there is a feature flag: only accounts with
// exactly this kdf_version create a key pair. Never `>=`: real KDF versions continue from 3.
// See core-js/docs/post-quantum/README.md#testing-on-prod
const PQ_KEY_TEST_KDF_VERSION = 2;

// Creates and uploads the user's post-quantum key pair if they don't have one yet.
// Call after unlock and sync, so a key already on the server is loaded first.
// Never throws: a failure here must not block unlocking the vault.
const ensurePqKeyPair = async () => {
  try {
    const kdfVersion = await global.jsCore.userService.getKdfVersion();
    if (kdfVersion !== PQ_KEY_TEST_KDF_VERSION) {
      return;
    }
    const masterPasswordHash = await global.jsCore.cryptoService.getKeyHash();
    if (!masterPasswordHash) {
      return;
    }
    await global.jsCore.cryptoService.ensureKeyPair(
      AsymmetricKeyType.MlKem768P384,
      (publicKey, encPrivateKey) => userServices.users_me_pq_keys({
        master_password_hash: masterPasswordHash,
        public_key: publicKey.keyB64,
        encrypted_private_key: encPrivateKey.encryptedString
      })
    );
  } catch (error) {
    if (error?.response?.status === 409) {
      // Another device uploaded a key first. Our pair was discarded; take the server's.
      try {
        await common.syncProfile();
      } catch (syncError) {
        console.error(syncError);
      }
      return;
    }
    console.error(error);
  }
}

const serviceSetApiToken = async () => {
  if (!service) return;
  const accessToken = await common.getAccessToken();
  await service.setApiToken(accessToken);
  const sessionToken = await common.getSessionToken();
  await service.setApiSessionToken(sessionToken);
}

const updateToken = async (response) => {
  const accessTokenType = response?.token_type || 'Bearer';
  const accessToken = response?.access_token || response?.token || null;
  const sessionToken = response?.session_token || accessToken;
  await common.updateAccessTokenType(accessTokenType);
  await common.updateAccessToken(accessToken);
  await common.updateSessionToken(sessionToken);
}

const remakeBackupPWL = async (payload) => {
  const userInfo = global.store.getState().auth.userInfo;
  if (payload.pwl_id && userInfo) {
    if (
      payload.kdf !== userInfo.kdf ||
      payload.kdf_iterations !== userInfo.kdf_iterations ||
      payload.kdf_memory !== userInfo.kdf_memory ||
      payload.kdf_parallelism !== userInfo.kdf_parallelism
    ) {
      await serviceSetApiToken();
      const encKey = await global.jsCore.cryptoService.getEncKey();
      const currentMasterPasswordHash = await global.jsCore.cryptoService.getKeyHash();
      let remakeResponse = null;
      if (payload.unlock_method === 'security_key') {
        remakeResponse = await service.remakeBackupPasswordless({
          id: payload.pwl_id,
          email: userInfo.email,
          currentEncKey: encKey.key,
          currentMasterPasswordHash,
          secret: payload.password,
          kdf: userInfo.kdf,
          kdfIterations: userInfo.kdf_iterations,
          kdfMemory: userInfo.kdf_memory,
          kdfParallelism: userInfo.kdf_parallelism
        })
      } else if (payload.unlock_method === 'passkey') {
        remakeResponse = await service.remakeBackupPasswordlessUsingPasskey({
          id: payload.pwl_id,
          email: userInfo.email,
          currentEncKey: encKey.key,
          currentMasterPasswordHash,
          secret: payload.password,
          kdf: userInfo.kdf,
          kdfIterations: userInfo.kdf_iterations,
          kdfMemory: userInfo.kdf_memory,
          kdfParallelism: userInfo.kdf_parallelism
        })
      }
      if (remakeResponse) {
        await coreServices.logout();
        return remakeResponse;
      }
    }
  }
  return null;
}

const unlockToVault = async (
  payload,
  query = null,
  callback = () => { }
) => {
  const request = payload?.is_otp ? userServices.users_session_otp(payload) : userServices.users_session(payload);
  const isOtp = payload.is_otp || false;
  delete payload.is_otp
  await request.then(async (response) => {
    if (response.is_factor2) {
      global.store.dispatch(storeActions.updateFactor2({ ...response, ...payload }));
      global.navigate(global.keys.OTP_CODE, {}, query || {})
    } else if (!response.is_factor2 && response.token) {
      global.store.dispatch(storeActions.updateFactor2({ ...response, ...payload }));
      global.navigate(global.keys.SETUP_2FA, {}, query || {})
    } else {
      await updateToken(response);
      await common.updateUnlockMethod(payload.unlock_method);
      await common.fetchUserInfo();
      await coreServices.unlock({
        ...response,
        ...payload
      });
      const remakeResponse = await remakeBackupPWL(payload);
      if (remakeResponse) {
        const newPayload = {
          ...payload,
          is_otp: isOtp,
          password: null,
          hashedPassword: remakeResponse.hashedPassword,
          keyB64: remakeResponse.key.keyB64,
          kdf: remakeResponse.kdf,
          kdf_iterations: remakeResponse.kdf_iterations,
          kdf_memory: remakeResponse.kdf_memory,
          kdf_parallelism: remakeResponse.kdf_parallelism
        }
        await unlockToVault(newPayload, query, callback)
      } else {
        const isSynced = await commonServices.sync_data();
        if (isSynced) {
          await ensurePqKeyPair();
          if (query) {
            callback();
          } else {
            global.navigate(global.keys.VAULT);
          }
        }
      }
    }
  }).catch((error) => {
    global.pushError(error)
  })
}

export default {
  serviceSetApiToken,
  updateToken,
  unlockToVault,
  ensurePqKeyPair,
  remakeBackupPWL
}

