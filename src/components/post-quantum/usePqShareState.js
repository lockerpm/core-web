import { useEffect, useMemo, useState } from 'react';
import { useSelector } from 'react-redux';

import pq from '../../utils/common/pq';

// Phase 4 warning state for My Shares and the notice: whether the gate is on, which shares
// hold an RSA copy, and which group members wait for a PQ key.
const usePqShareState = () => {
  const myShares = useSelector((state) => state.share.myShares);
  const syncProfile = useSelector((state) => state.sync.syncProfile);

  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      const isEnabled = await pq.isPqWarningEnabled();
      if (active) {
        setEnabled(isEnabled);
      }
    })();
    return () => { active = false };
  }, [myShares, syncProfile]);

  const unsafeShares = useMemo(() => {
    if (!enabled) {
      return [];
    }
    return (myShares || []).filter((s) => pq.isShareUnsafe(s));
  }, [enabled, myShares]);

  const getShare = (organizationId) => (myShares || []).find((s) => s.id === organizationId) || null;

  const getRsaHolders = (organizationId) => {
    const share = getShare(organizationId);
    return enabled && share ? pq.getShareRsaHolders(share) : [];
  };

  const getWaitingMembers = (organizationId) => {
    const share = getShare(organizationId);
    return enabled && share ? pq.getWaitingGroupMembers(share) : [];
  };

  return {
    enabled,
    unsafeShares,
    getRsaHolders,
    getWaitingMembers
  };
};

export default usePqShareState;
