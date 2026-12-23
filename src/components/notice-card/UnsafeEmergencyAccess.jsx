import React, { useEffect, useState } from 'react';
import { useTranslation } from "react-i18next";

import {
  Card,
  Button
} from '@lockerpm/design';

import {
  ArrowRightOutlined,
  CloseOutlined
} from "@ant-design/icons";

import emergencyAccessServices from '../../services/emergency-access';

import global from '../../config/global';
import pq from '../../utils/common/pq';

// Post-quantum phase 4: the user's emergency access keys that are still RSA (`key_type` on
// `GET /emergency_access/trusted`). Same gate as the unsafe shares notice.
function UnsafeEmergencyAccess() {
  const { t } = useTranslation();
  const [count, setCount] = useState(0);
  const [closed, setClosed] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      let unsafe = 0;
      try {
        if (await pq.isPqWarningEnabled()) {
          const contacts = await emergencyAccessServices.list_trusted();
          unsafe = (contacts || []).filter((c) => pq.holdsRsaCopy(c.key_type)).length;
        }
      } catch (error) {
        unsafe = 0;
      }
      if (active) {
        setCount(unsafe);
      }
    })();
    return () => { active = false };
  }, []);

  if (closed || count === 0) {
    return <></>;
  }

  return (
    <div className="p-4 md:px-8 unsafe-emergency-access">
      <Card>
        <div className='flex flex-col gap-2'>
          <div className='flex justify-between'>
            <p>
              {t('post_quantum.emergency_access.notice_description', { count })}
            </p>
            <Button
              type='text'
              size='small'
              icon={<CloseOutlined />}
              onClick={() => setClosed(true)}
            />
          </div>
          <div>
            <Button
              type='primary'
              ghost
              className='font-semibold'
              onClick={() => {
                setClosed(true);
                global.navigate(global.keys.SETTINGS_SECURITY, {}, { emergency_access: true, invite: false });
              }}
            >
              {t('post_quantum.emergency_access.notice_button')}
              <ArrowRightOutlined />
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}

export default UnsafeEmergencyAccess;
