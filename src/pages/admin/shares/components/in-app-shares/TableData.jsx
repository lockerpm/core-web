import React, { useMemo } from "react";
import { useSelector } from 'react-redux';
import { useTranslation } from "react-i18next";

import {
  Table,
  Tag
} from '@lockerpm/design';

import itemsComponents from "../../../../../components/items";
import cipherComponents from "../../../../../components/cipher";
import folderComponents from "../../../../../components/folder";
import inAppShareComponents from "../../../../../components/in-app-share";
import postQuantumComponents from "../../../../../components/post-quantum";

import common from "../../../../../utils/common";
import global from "../../../../../config/global";

const TableData = (props) => {
  const { TextCopy } = itemsComponents;
  const { Actions, SharedWith } = inAppShareComponents;
  const { ShareEncryptionStatus, ShareRsaWarning, usePqShareState } = postQuantumComponents;
  const CipherName = cipherComponents.Name;
  const FolderName = folderComponents.Name;
  const { t } = useTranslation();
  const {
    loading = false,
    className = '',
    data = [],
    params = {},
    isFolder = false,
    onUpdate = () => {},
    onStopSharing = () => {},
    onDetail = () => {}
  } = props;

  const locale = useSelector((state) => state.system.locale);
  const myShares = useSelector((state) => state.share.myShares);
  const pqState = usePqShareState();

  const columns = useMemo(() => {
    return [
      {
        title: t('common.no'),
        dataIndex: 'stt',
        key: 'stt',
        align: 'center',
        width: 50,
      },
      {
        title: t('common.name'),
        dataIndex: 'title',
        key: 'name',
        align: 'left',
        width: 250,
        render: (_, record) => {
          const suffix = <ShareRsaWarning
            className="ml-2"
            organizationId={record.organizationId}
            pqState={pqState}
          />
          return isFolder ? <FolderName item={record} suffix={suffix}/> : <CipherName
            cipher={record}
            suffix={suffix}
            onClick={() => onDetail(record)}
          />
        }
      },
      {
        title: t('shares.shared_with'),
        dataIndex: 'shared_with',
        key: 'shared_with',
        align: 'center',
        width: 200,
        render: (_, record) => <SharedWith cipher={record}/>
      },
      {
        title: t('common.type'),
        dataIndex: 'title',
        key: 'name',
        width: 150,
        align: 'left',
        hide: isFolder,
        render: (_, record) => t(common.cipherTypeInfo('type', record.cipher_type || record.type).name)
      },
      {
        title: t('common.updated_time'),
        dataIndex: 'revisionDate',
        key: 'revisionDate',
        align: 'center',
        width: 200,
        render: (_, record) => <TextCopy
          value={record.revisionDate ? common.timeFromNow(record.revisionDate) : common.timeFromNow(record.access_time)}
          align={'center'}
        />
      },
      {
        title: t('common.actions'),
        dataIndex: 'actions',
        key: 'actions',
        align: 'right',
        fixed: 'right',
        width: 150,
        render: (_, record) => {
          let status = <></>
          const share = myShares.find(s => s.id === record.organizationId) || { members: [], groups: [] }
          const confirmMember = share.members.find((m) => m.status === global.constants.STATUS.ACCEPTED);
          if (confirmMember) {
            status = <Tag color="warning">
              {t('common.confirm_required')}
            </Tag>
          }
          return <div className="flex items-center gap-2 justify-end">
            <ShareEncryptionStatus
              organizationId={record.organizationId}
              pqState={pqState}
            />
            {status}
            <Actions
              item={record}
              needsRotate={pqState.getRsaHolders(record.organizationId).length > 0}
              onUpdate={onUpdate}
              onStopSharing={onStopSharing}
            />
          </div>
        }
      },
    ].filter((c) => !c.hide)
  }, [isFolder, locale, myShares, pqState])

  return (
    <Table
      className={className}
      columns={columns}
      dataSource={data.map((d, index) => ({ ...d, stt: index + 1 + (params.page - 1) * params.size }))}
      loading={loading}
      pagination={false}
      rowKey={(record) => record?.id}
      size="small"
      scroll={{ x: global.constants.MAX_TABLE_WIDTH }}
    />
  );
}

export default TableData;
