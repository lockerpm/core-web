import React, { useEffect, useState } from 'react';
import { useTranslation } from "react-i18next";

import {
  Modal,
  Button,
  Spin
} from '@lockerpm/design';

import global from '../../config/global';
import pq from '../../utils/common/pq';

// Who blocks a rotation, as one line each: "email" or "email (group name)"
export const formatUnready = (unready = []) => {
  return unready.map((u) => u.type === 'group_member' ? `${u.email} (${u.groupName || u.groupId})` : u.email);
};

// Post-quantum phase 4, one share: "Update encryption" rotates the share key in place.
// If every member who holds a key has a PQ key, the owner confirms. Otherwise those members are
// listed, and the owner cancels or removes them (a group only as a whole).
function RotateShareModal(props) {
  const { t } = useTranslation();
  const {
    visible = false,
    organizationId = null,
    onClose = () => {}
  } = props;

  const [loading, setLoading] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [unready, setUnready] = useState([]);

  useEffect(() => {
    if (visible && organizationId) {
      checkReadiness();
    } else {
      setUnready([]);
    }
  }, [visible, organizationId]);

  const checkReadiness = async () => {
    setLoading(true);
    try {
      const share = global.store.getState().share.myShares.find((s) => s.id === organizationId);
      if (share) {
        const readiness = await pq.getRotationReadiness(share);
        setUnready(readiness.unready);
      }
    } catch (error) {
      global.pushError(error);
    }
    setLoading(false);
  };

  const rotate = async (removeUnready) => {
    setRotating(true);
    try {
      const result = await pq.rotateShareKey(organizationId, { removeUnready });
      if (result.rotated) {
        await pq.finishRotation();
        global.pushSuccess(t('post_quantum.rotate.success'));
        onClose();
      } else if (result.ended) {
        await pq.finishRotation();
        global.pushSuccess(t('notification.success.sharing.stop_share_success'));
        onClose();
      } else {
        // Someone lost or never had a PQ key meanwhile
        setUnready(result.unready);
      }
    } catch (error) {
      global.pushError(error);
    }
    setRotating(false);
  };

  const shareName = organizationId ? pq.getShareName(organizationId) : '';

  return (
    <Modal
      title={t('post_quantum.rotate.title')}
      open={visible}
      onCancel={() => !rotating && onClose()}
      maskClosable={!rotating}
      closable={!rotating}
      footer={<div className='flex justify-end gap-2'>
        <Button disabled={rotating} onClick={onClose}>
          {t('button.cancel')}
        </Button>
        {
          unready.length === 0 ? <Button
            type='primary'
            loading={rotating}
            disabled={loading}
            onClick={() => rotate(false)}
          >
            {t('post_quantum.rotate.button')}
          </Button> : <Button
            type='primary'
            danger
            loading={rotating}
            disabled={loading}
            onClick={() => rotate(true)}
          >
            {t('post_quantum.rotate.remove_and_update')}
          </Button>
        }
      </div>}
    >
      <Spin spinning={loading}>
        <div className='flex flex-col gap-2'>
          <p className='font-semibold'>{shareName}</p>
          {
            unready.length === 0 ? <p>{t('post_quantum.rotate.description')}</p> : <>
              <p>{t('post_quantum.rotate.unready_description')}</p>
              <ul className='list-disc pl-5 max-h-[160px] overflow-auto'>
                {formatUnready(unready).map((line) => <li key={line}>{line}</li>)}
              </ul>
              {
                unready.some((u) => u.type === 'group_member') && <p className='text-xs'>
                  {t('post_quantum.rotate.group_note')}
                </p>
              }
            </>
          }
        </div>
      </Spin>
    </Modal>
  );
}

export default RotateShareModal;
