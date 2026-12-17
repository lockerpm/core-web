import React, { useState } from 'react';
import { useTranslation } from "react-i18next";

import {
  Tag,
  Tooltip
} from '@lockerpm/design';

import global from '../../config/global';
import pq from '../../utils/common/pq';

// My Shares mark for one share (post-quantum phase 4): "N waiting for a PQ key" with an Add action.
// The RSA warning sits next to the share's name (ShareRsaWarning).
// `pqState` comes from usePqShareState, called once per list.
function ShareEncryptionStatus(props) {
  const { t } = useTranslation();
  const {
    organizationId = null,
    pqState = {}
  } = props;

  const [adding, setAdding] = useState(false);

  if (!pqState.enabled || !organizationId) {
    return <></>;
  }

  const waiting = pqState.getWaitingMembers(organizationId);

  const addWaiting = async () => {
    if (adding) {
      return;
    }
    setAdding(true);
    try {
      const { added, waiting: stillWaiting } = await pq.addWaitingGroupMembers(organizationId);
      if (added.length > 0) {
        global.pushSuccess(t('post_quantum.shares.waiting_added', { count: added.length }));
      }
      if (stillWaiting.length > 0) {
        global.notification(
          'info',
          t('post_quantum.shares.waiting_title'),
          t('post_quantum.shares.still_waiting', { emails: stillWaiting.join(', ') })
        );
      }
    } catch (error) {
      global.pushError(error);
    }
    setAdding(false);
  };

  return <>
    {
      waiting.length > 0 && <Tooltip
        title={<div>
          <p>{t('post_quantum.shares.waiting_tooltip')}</p>
          <ul className='list-disc pl-4'>
            {waiting.map((w, index) => <li key={index}>{w.email} ({w.groupName || w.groupId})</li>)}
          </ul>
        </div>}
      >
        <Tag
          color='warning'
          className='cursor-pointer mr-0'
          onClick={addWaiting}
        >
          {t('post_quantum.shares.waiting', { count: waiting.length })}
        </Tag>
      </Tooltip>
    }
  </>;
}

export default ShareEncryptionStatus;
