import React from 'react';
import { useTranslation } from "react-i18next";

import {
  Card,
  Button
} from '@lockerpm/design';

import {
  ArrowRightOutlined,
  CloseOutlined
} from "@ant-design/icons";

import global from '../../config/global';

// Post-quantum phase 4: the user has items shared in an unsafe way (an RSA copy of a share key)
function UnsafeShares(props) {
  const { t } = useTranslation();
  const {
    count = 0,
    menuType = global.constants.MENU_TYPES.CIPHERS,
    onClose = () => {}
  } = props;
  return (
    <div className="p-4 md:px-8 unsafe-shares">
      <Card>
        <div className='flex flex-col gap-2'>
          <div className='flex justify-between'>
            <p>
              {t('post_quantum.notice.description', { count })}
            </p>
            <Button
              type='text'
              size='small'
              icon={<CloseOutlined />}
              onClick={onClose}
            />
          </div>
          <div>
            <Button
              type='primary'
              ghost
              className='font-semibold'
              onClick={() => {
                onClose();
                global.navigate(global.keys.MY_SHARED_ITEMS, {}, { menu_type: menuType });
              }}
            >
              {t('post_quantum.notice.button')}
              <ArrowRightOutlined />
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}

export default UnsafeShares;
