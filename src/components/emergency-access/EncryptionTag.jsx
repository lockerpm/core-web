import React from "react";
import { useTranslation } from "react-i18next";

import {
  Tag,
  Tooltip
} from '@lockerpm/design';

import pq from "../../utils/common/pq";

// Post-quantum phase 4: a trusted contact whose emergency access key is still RSA
// (`pq_unsafe`, set by pq.annotateTrustedContacts)
const EncryptionTag = (props) => {
  const { t } = useTranslation();
  const { contact = null } = props;
  if (!contact?.pq_unsafe) {
    return <></>;
  }
  let hint = 'post_quantum.emergency_access.needs_pq_key';
  if (contact.pq_ready) {
    hint = pq.isRecoveryInProgress(contact)
      ? 'post_quantum.emergency_access.recovery_in_progress'
      : 'post_quantum.emergency_access.can_update';
  }
  return <Tooltip
    title={<div>
      <p>{t('post_quantum.emergency_access.unsafe')}</p>
      <p className="mt-1">{t(hint)}</p>
    </div>}
  >
    <Tag color="error" className="ml-1">
      {t('post_quantum.emergency_access.tag')}
    </Tag>
  </Tooltip>;
}

export default EncryptionTag;
