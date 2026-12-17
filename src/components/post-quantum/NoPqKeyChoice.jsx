import React, { useState } from 'react';
import { useTranslation } from "react-i18next";

import {
  Modal,
  Radio,
  Space
} from '@lockerpm/design';

import {
  ExclamationCircleOutlined
} from '@ant-design/icons';

import pq from '../../utils/common/pq';

const { NO_PQ_CHOICES } = pq;

// Where the dialog is used: it words "don't share" and "clone" for the situation.
const MODES = {
  SHARE: 'share', // new share, or members and groups added to a share
  CONFIRM: 'confirm', // confirming a pending member
  NOTIFICATION: 'notification' // new group members (member_to_group_share)
};

function NoPqKeyChoice(props) {
  const { t } = useTranslation();
  const {
    emails = [],
    mode = MODES.SHARE,
    hasGroups = false,
    onChange = () => {}
  } = props;

  // Only group members wait in My Shares; groups exist only on enterprise plans
  const skipDescriptionKey = mode === MODES.SHARE && hasGroups
    ? 'post_quantum.no_pq_key.skip_description_share_group'
    : `post_quantum.no_pq_key.skip_description_${mode}`;

  const [value, setValue] = useState(NO_PQ_CHOICES.SKIP);

  const options = [
    {
      value: NO_PQ_CHOICES.SKIP,
      label: t('post_quantum.no_pq_key.skip'),
      description: t(skipDescriptionKey)
    },
    {
      value: NO_PQ_CHOICES.CLONE,
      label: t('post_quantum.no_pq_key.clone'),
      description: t(`post_quantum.no_pq_key.clone_description_${mode}`)
    },
    {
      value: NO_PQ_CHOICES.RSA,
      label: t('post_quantum.no_pq_key.rsa'),
      description: t('post_quantum.no_pq_key.rsa_description')
    },
    {
      value: NO_PQ_CHOICES.DISMISS,
      label: t('post_quantum.no_pq_key.dismiss'),
      description: t('post_quantum.no_pq_key.dismiss_description'),
      hide: mode !== MODES.NOTIFICATION
    }
  ].filter((o) => !o.hide);

  return (
    <div className='flex flex-col gap-3'>
      <p>{t('post_quantum.no_pq_key.description')}</p>
      <ul className='list-disc pl-5 max-h-[120px] overflow-auto'>
        {
          emails.map((email) => <li key={email} className='font-semibold'>{email}</li>)
        }
      </ul>
      <Radio.Group
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          onChange(e.target.value);
        }}
      >
        <Space direction='vertical' size={12}>
          {
            options.map((o) => <Radio key={o.value} value={o.value}>
              <p className='font-semibold'>{o.label}</p>
              <p className='text-sm'>{o.description}</p>
            </Radio>)
          }
        </Space>
      </Radio.Group>
    </div>
  );
}

// Shows the shared "no PQ key" dialog. Resolves to one of NO_PQ_CHOICES, or null when cancelled.
// The default is "don't share", so the weak choice is never a click-through.
const askNoPqKeyChoice = ({ t, emails = [], mode = MODES.SHARE, hasGroups = false }) => {
  return new Promise((resolve) => {
    let choice = NO_PQ_CHOICES.SKIP;
    Modal.confirm({
      title: t('post_quantum.no_pq_key.title'),
      icon: <ExclamationCircleOutlined />,
      width: 560,
      content: <NoPqKeyChoice
        emails={[...new Set(emails)]}
        mode={mode}
        hasGroups={hasGroups}
        onChange={(v) => { choice = v }}
      />,
      okText: t('button.continue'),
      cancelText: t('button.cancel'),
      okButtonProps: { danger: false },
      onOk: () => resolve(choice),
      onCancel: () => resolve(null)
    });
  });
};

NoPqKeyChoice.MODES = MODES;
NoPqKeyChoice.ask = askNoPqKeyChoice;

export default NoPqKeyChoice;
