import React, { useEffect, useState } from 'react';
import { useTranslation } from "react-i18next";

import {
  Modal,
  Button,
  Checkbox,
  Radio,
  Space,
  Progress
} from '@lockerpm/design';

import commonServices from '../../services/common';

import global from '../../config/global';
import common from '../../utils/common';
import pq from '../../utils/common/pq';

import { formatUnready } from './RotateShareModal';

// What to do with items that have members without a PQ key
const UNREADY_MODES = {
  STOP: 'stop', // change nothing
  READY_ONLY: 'ready_only', // only items whose members are all ready (default)
  REMOVE: 'remove' // all items, removing members without a PQ key
};

// Post-quantum phase 4, several shares: the owner picks shares and what to do with unready
// members. Items are rotated one at a time, with progress and a list of failures to retry.
function BulkRotateModal(props) {
  const { t } = useTranslation();
  const {
    visible = false,
    shares = [], // unsafe shares from usePqShareState
    onClose = () => {}
  } = props;

  const [items, setItems] = useState([]);
  const [selected, setSelected] = useState([]);
  const [mode, setMode] = useState(UNREADY_MODES.READY_ONLY);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [result, setResult] = useState(null);

  // Snapshot on open: the list changes while items are rotated and synced
  useEffect(() => {
    if (visible) {
      const snapshot = shares.map((s) => ({ id: s.id, name: pq.getShareName(s.id) }));
      setItems(snapshot);
      setSelected(snapshot.map((s) => s.id));
      setMode(UNREADY_MODES.READY_ONLY);
      setProgress({ done: 0, total: 0 });
      setResult(null);
    }
  }, [visible]);

  const nameOf = (id) => items.find((i) => i.id === id)?.name || id;

  const syncAll = async () => {
    await commonServices.sync_data(false);
    await common.getMyShares();
  };

  // "Stop": check every selected share first, and change nothing if one has unready members
  const findBlocked = async (ids) => {
    const blocked = [];
    for (const id of ids) {
      const share = global.store.getState().share.myShares.find((s) => s.id === id);
      if (share) {
        const readiness = await pq.getRotationReadiness(share);
        if (readiness.unready.length > 0) {
          blocked.push({ id, unready: readiness.unready });
        }
      }
    }
    return blocked;
  };

  const run = async (ids) => {
    setRunning(true);
    setResult(null);
    setProgress({ done: 0, total: ids.length });
    const updated = [];
    const skipped = [];
    const failed = [];
    try {
      await syncAll();
      if (mode === UNREADY_MODES.STOP) {
        const blocked = await findBlocked(ids);
        if (blocked.length > 0) {
          setResult({ stopped: true, updated, skipped: blocked, failed });
          setRunning(false);
          return;
        }
      }
      for (let index = 0; index < ids.length; index += 1) {
        const id = ids[index];
        try {
          const r = await pq.rotateShareKey(id, {
            removeUnready: mode === UNREADY_MODES.REMOVE,
            skipInitialSync: true
          });
          if (r.rotated || r.ended) {
            updated.push(id);
          } else {
            skipped.push({ id, unready: r.unready });
          }
        } catch (error) {
          const { message } = common.getErrorMessage(error);
          failed.push({ id, message: message || error?.message });
        }
        setProgress({ done: index + 1, total: ids.length });
      }
      if (updated.length > 0) {
        await pq.finishRotation();
      }
    } catch (error) {
      global.pushError(error);
    }
    setResult({ stopped: false, updated, skipped, failed });
    setRunning(false);
  };

  const allSelected = items.length > 0 && selected.length === items.length;

  return (
    <Modal
      title={t('post_quantum.bulk.title')}
      open={visible}
      width={600}
      onCancel={() => !running && onClose()}
      maskClosable={!running}
      closable={!running}
      footer={<div className='flex justify-end gap-2'>
        <Button disabled={running} onClick={onClose}>
          {result ? t('button.close') : t('button.cancel')}
        </Button>
        {
          result?.failed?.length > 0 && <Button
            disabled={running}
            onClick={() => run(result.failed.map((f) => f.id))}
          >
            {t('post_quantum.bulk.retry_failed')}
          </Button>
        }
        {
          !result && <Button
            type='primary'
            loading={running}
            disabled={selected.length === 0}
            onClick={() => run(selected)}
          >
            {t('post_quantum.rotate.button')}
          </Button>
        }
      </div>}
    >
      <div className='flex flex-col gap-4'>
        <p>{t('post_quantum.bulk.description')}</p>
        <div>
          <Checkbox
            checked={allSelected}
            indeterminate={selected.length > 0 && !allSelected}
            disabled={running || !!result}
            onChange={(e) => setSelected(e.target.checked ? items.map((i) => i.id) : [])}
          >
            <span className='font-semibold'>{t('post_quantum.bulk.select_all')}</span>
          </Checkbox>
          <div className='flex flex-col gap-1 mt-2 pl-6 max-h-[200px] overflow-auto'>
            {
              items.map((item) => <Checkbox
                key={item.id}
                checked={selected.includes(item.id)}
                disabled={running || !!result}
                onChange={(e) => setSelected(
                  e.target.checked ? [...selected, item.id] : selected.filter((id) => id !== item.id)
                )}
              >
                {item.name}
              </Checkbox>)
            }
          </div>
        </div>
        <div>
          <p className='font-semibold mb-2'>{t('post_quantum.bulk.unready_question')}</p>
          <Radio.Group
            value={mode}
            disabled={running || !!result}
            onChange={(e) => setMode(e.target.value)}
          >
            <Space direction='vertical'>
              <Radio value={UNREADY_MODES.READY_ONLY}>{t('post_quantum.bulk.mode_ready_only')}</Radio>
              <Radio value={UNREADY_MODES.REMOVE}>{t('post_quantum.bulk.mode_remove')}</Radio>
              <Radio value={UNREADY_MODES.STOP}>{t('post_quantum.bulk.mode_stop')}</Radio>
            </Space>
          </Radio.Group>
        </div>
        {
          progress.total > 0 && <Progress
            percent={Math.round((progress.done / progress.total) * 100)}
            format={() => `${progress.done}/${progress.total}`}
          />
        }
        {
          result && <div className='flex flex-col gap-2'>
            {
              result.stopped && <p className='text-warning'>{t('post_quantum.bulk.stopped')}</p>
            }
            {
              !result.stopped && <p>{t('post_quantum.bulk.updated', { count: result.updated.length })}</p>
            }
            {
              result.skipped.length > 0 && <div>
                <p className='font-semibold'>{t('post_quantum.bulk.skipped')}</p>
                <ul className='list-disc pl-5 text-xs'>
                  {
                    result.skipped.map((s) => <li key={s.id}>
                      {nameOf(s.id)}: {formatUnready(s.unready).join(', ')}
                    </li>)
                  }
                </ul>
              </div>
            }
            {
              result.failed.length > 0 && <div>
                <p className='font-semibold text-danger'>{t('post_quantum.bulk.failed')}</p>
                <ul className='list-disc pl-5 text-xs'>
                  {
                    result.failed.map((f) => <li key={f.id}>
                      {nameOf(f.id)}{f.message ? `: ${f.message}` : ''}
                    </li>)
                  }
                </ul>
              </div>
            }
          </div>
        }
      </div>
    </Modal>
  );
}

export default BulkRotateModal;
