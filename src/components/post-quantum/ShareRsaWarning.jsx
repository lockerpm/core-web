import React from 'react';
import { useTranslation } from "react-i18next";

import {
  Tooltip
} from '@lockerpm/design';

import {
  ExclamationCircleFilled
} from '@ant-design/icons';

// Post-quantum phase 4, shown next to a share's name in My Shares: an icon for a share in which
// someone holds an RSA copy of the key. Its tooltip lists them and points to "Update encryption"
// in the row's actions menu. `pqState` comes from usePqShareState, called once per list.
function ShareRsaWarning(props) {
  const { t } = useTranslation();
  const {
    className = '',
    organizationId = null,
    pqState = {}
  } = props;

  if (!pqState.enabled || !organizationId) {
    return <></>;
  }

  const holders = pqState.getRsaHolders(organizationId);
  if (holders.length === 0) {
    return <></>;
  }

  return <Tooltip
    title={<div>
      <p>{t('post_quantum.shares.rsa_holders')}</p>
      <ul className='list-disc pl-4'>
        {
          holders.map((h, index) => <li key={index}>
            {h.type === 'owner' ? t('post_quantum.shares.you') : h.email}
            {h.type === 'group_member' ? ` (${h.groupName || h.groupId})` : ''}
          </li>)
        }
      </ul>
      <p className='mt-1'>{t('post_quantum.shares.use_actions_menu')}</p>
    </div>}
  >
    <ExclamationCircleFilled
      className={`text-danger ${className}`}
      aria-label={t('post_quantum.shares.update_encryption')}
    />
  </Tooltip>;
}

export default ShareRsaWarning;
