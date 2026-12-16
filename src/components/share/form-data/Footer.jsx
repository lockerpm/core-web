import React from 'react';
import { useSelector } from 'react-redux';
import { useTranslation } from "react-i18next";

import {
  Space,
  Button,
} from '@lockerpm/design';

import NoPqKeyChoice from '../../post-quantum/NoPqKeyChoice';

import sharingServices from '../../../services/sharing';
import quickShareServices from '../../../services/quick-share';

import global from '../../../config/global';
import common from '../../../utils/common';
import pq from '../../../utils/common/pq';

function Footer(props) {
  const {
    form = null,
    step = 1,
    callingAPI = false,
    item = null,
    menuType = null,
    menuTypes = {},
    originCipher = null,
    originCollection = null,
    collectionCiphers = [],
    newMembers = [],
    newGroups = [],
    orgKey = null,
    sharingKey = null,
    setStep = () => {},
    onClose = () => {},
    setCallingAPI = () => {},
    onReview = () => {}
  } = props
  const { t } = useTranslation()
  const allCiphers = useSelector((state) => state.cipher.allCiphers)

  // Post-quantum phase 4: people who would get an RSA copy are asked about first.
  // Returns the members and groups to send, and who gets a clone; null when cancelled.
  const resolveRecipients = async () => {
    const all = { members: newMembers, groups: newGroups, clonePeople: [] }
    if (!(await pq.isPqWarningEnabled())) {
      return all
    }
    const people = pq.getRsaRecipients(newMembers, newGroups)
    if (!people.length) {
      return all
    }
    const choice = await NoPqKeyChoice.ask({
      t,
      emails: people.map((p) => p.email),
      mode: NoPqKeyChoice.MODES.SHARE,
      hasGroups: people.some((p) => p.groupId)
    })
    if (!choice) {
      return null
    }
    if (choice === pq.NO_PQ_CHOICES.RSA) {
      return all
    }
    const clonePeople = choice === pq.NO_PQ_CHOICES.CLONE
      ? people.filter((p, index) => people.findIndex((q) => q.email === p.email) === index)
      : []
    return { ...pq.withoutRsaRecipients(newMembers, newGroups), clonePeople }
  }

  const hasRecipients = (recipients) => {
    return recipients.members.length > 0 || recipients.groups.length > 0
  }

  const shareClones = async (clonePeople, share) => {
    if (!clonePeople.length) {
      return
    }
    try {
      await share()
      global.pushSuccess(t('post_quantum.no_pq_key.clone_shared'))
    } catch (error) {
      global.pushError(error)
    }
  }

  const handleShare = async () => {
    form.validateFields().then(async (values) => {
      if (values.cipherId) {
        setCallingAPI(true);
        await quickShare(values);
        setCallingAPI(false);
        return
      }
      setCallingAPI(true);
      const recipients = await resolveRecipients()
      if (!recipients) {
        setCallingAPI(false);
        return
      }
      if (!values.items) {
        await shareFolder(recipients)
      } else {
        await shareCiphers(values, recipients)
      }
      setCallingAPI(false);
    })
  }

  const handleSave = async () => {
    form.validateFields().then(async () => {
      setCallingAPI(true);
      const recipients = await resolveRecipients()
      if (!recipients) {
        setCallingAPI(false);
        return
      }
      if (originCipher) {
        await shareCipher(recipients)
      } else {
        await shareFolder(recipients)
      }
      setCallingAPI(false);
      onClose();
    })
  }

  const shareCiphers = async (values, recipients) => {
    const selectedCiphers = allCiphers.filter((c) => values.items.includes(c.id));
    const cloneAll = () => Promise.all(
      selectedCiphers.map((c) => pq.cloneCipherAndShare(c, recipients.clonePeople))
    )
    if (!hasRecipients(recipients)) {
      await shareClones(recipients.clonePeople, cloneAll)
      onClose();
      return
    }
    const sharedCiphers = await Promise.all(selectedCiphers.map(async (c) => {
      let _orgKey = orgKey
      if (c.organizationId) {
        _orgKey = await global.jsCore.cryptoService.getOrgKey(c.organizationId)
      }
      const { data } = await common.getEncCipherForRequest(c, {
        noCheck: true,
        encKey: _orgKey
      })
      return {
        cipher: { id: c.id, ...data },
        members: recipients.members,
        groups: recipients.groups
      }
    }))
    await sharingServices.sharing_multiple({
      sharing_key: sharingKey,
      ciphers: sharedCiphers
    }).then(async () => {
      global.pushSuccess(t('notification.success.sharing.share_items_success'))
      await shareClones(recipients.clonePeople, cloneAll)
      onClose();
    }).catch((error) => {
      global.pushError(error)
    })
  }

  const shareCipher = async (recipients) => {
    const cloneOne = () => pq.cloneCipherAndShare(originCipher, recipients.clonePeople)
    if (!hasRecipients(recipients)) {
      await shareClones(recipients.clonePeople, cloneOne)
      onClose();
      return
    }
    const { data } = await common.getEncCipherForRequest(originCipher, {
      noCheck: true,
      encKey: orgKey
    });
    await sharingServices.share({
      sharing_key: sharingKey,
      cipher: { id: originCipher.id, ...data },
      members: recipients.members,
      groups: recipients.groups
    }).then(async () => {
      common.getMyShares();
      global.pushSuccess(t('notification.success.sharing.update_share_success'))
      await shareClones(recipients.clonePeople, cloneOne)
      onClose();
    }).catch((error) => {
      global.pushError(error)
    })
  }

  const shareFolder = async (recipients) => {
    const cloneFolder = () => pq.cloneFolderAndShare(
      originCollection,
      collectionCiphers,
      recipients.clonePeople
    )
    if (!hasRecipients(recipients)) {
      await shareClones(recipients.clonePeople, cloneFolder)
      onClose();
      return
    }
    const collection = await global.jsCore.cryptoService.encrypt(
      originCollection.name,
      orgKey
    )
    const collectionName = collection.encryptedString
    const ciphers = await Promise.all(
      collectionCiphers.map(async cipher => {
        const { data } = await common.getEncCipherForRequest(cipher, {
          noCheck: true,
          encKey: orgKey
        })
        return {
          id: cipher.id,
          ...data
        }
      })
    )
    const payload = {
      sharing_key: sharingKey,
      folder: {
        id: originCollection.id,
        name: collectionName,
        ciphers
      },
      members: recipients.members
    }
    if (originCollection?.organizationId) {
      await sharingServices.add_sharing_members(originCollection.organizationId, payload).then(async () => {
        common.getMyShares();
        global.pushSuccess(t('notification.success.sharing.share_folder_success'))
        await shareClones(recipients.clonePeople, cloneFolder)
        onClose();        
      }).catch((error) => {
        global.pushError(error)
      })
    } else {
      await sharingServices.update_sharing(payload).then(async () => {
        global.pushSuccess(t('notification.success.sharing.share_folder_success'))
        await shareClones(recipients.clonePeople, cloneFolder)
        onClose();
      }).catch((error) => {
        global.pushError(error)
      })
    }
  }

  const quickShare = async (values) => {
    const quickRequest = await common.quickShareForRequest(values);
    await quickShareServices.create(quickRequest).then(async (response) => {
      global.pushSuccess(t('notification.success.sharing.share_folder_success'))
      await common.getQuickShares();
      onReview(response.id);
      onClose();
    }).catch((error) => {
      global.pushError(error)
    })
  }

  const handleContinue = () => {
    setStep(step + 1)
  }

  return (
    <Space className='flex items-center justify-end'>
      {
        (step === 1 || item) && <Button
          disabled={callingAPI}
          onClick={onClose}
        >
          {t('button.cancel')}
        </Button>
      }
      {
        (step !== 1 && !item) && <Button
          disabled={callingAPI}
          onClick={() => setStep(step - 1)}
        >
          {t('button.back')}
        </Button>
      }
      {
        step === 1 && <Button
          type="primary"
          onClick={handleContinue}
        >
          { t('button.continue') } 
        </Button>
      }
      {
        step === 2 && menuType === menuTypes.QUICK_SHARES && <Button
          type="primary"
          loading={callingAPI}
          onClick={handleShare}
        >
          { t('shares.new_share.get_shareable_link') } 
        </Button>
      }
      {
        step === 2 && !item && menuType !== menuTypes.QUICK_SHARES && <Button
          type="primary"
          loading={callingAPI}
          onClick={handleShare}
        >
          { t('button.share') } 
        </Button>
      }
      {
        step === 2 && item && menuType !== menuTypes.QUICK_SHARES && <Button
          type="primary"
          loading={callingAPI}
          onClick={handleSave}
        >
          { t('button.update') } 
        </Button>
      }
    </Space>
  );
}

export default Footer;
