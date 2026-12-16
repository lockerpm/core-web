import React, { useMemo, useState } from "react";
import { useSelector } from 'react-redux';
import { useTranslation } from "react-i18next";

import {
  Space,
  Button,
  Dropdown,
  Badge,
} from '@lockerpm/design';

import {
  EllipsisOutlined,
} from "@ant-design/icons";

import RotateShareModal from "../post-quantum/RotateShareModal";

const Actions = (props) => {
  const { t } = useTranslation()

  const {
    className = '',
    item = null,
    needsRotate = false,
    onUpdate = () => {},
    onStopSharing = () => {},
  } = props;

  const locale = useSelector((state) => state.system.locale);

  const [rotateVisible, setRotateVisible] = useState(false);

  const generalMenus = useMemo(() => {
    return [
      {
        key: 'update_encryption',
        hide: !needsRotate,
        danger: true,
        label: t('post_quantum.shares.update_encryption'),
        onClick: () => setRotateVisible(true)
      },
      {
        key: 'edit',
        label: t('inventory.actions.edit'),
        onClick: () => onUpdate(item)
      },
      {
        key: 'stop_sharing',
        label: t('inventory.actions.stop_sharing'),
        onClick: () => onStopSharing(item)
      },
    ].filter((m) => !m.hide)
  }, [item, locale, needsRotate])

  return (
    <div className={className}>
      <Space size={[4, 4]}>
        <Dropdown
          menu={{ items: generalMenus }}
          trigger={['click']}
        >
          <Badge dot={needsRotate} offset={[-4, 4]}>
            <Button
              type="text"
              size="small"
              icon={<EllipsisOutlined style={{ fontSize: 16 }}/>}
            />
          </Badge>
        </Dropdown>
      </Space>
      {
        needsRotate && <RotateShareModal
          visible={rotateVisible}
          organizationId={item?.organizationId}
          onClose={() => setRotateVisible(false)}
        />
      }
    </div>
  );
}

export default Actions;
