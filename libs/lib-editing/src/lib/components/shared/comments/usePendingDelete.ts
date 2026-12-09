'use client';

import { useCallback, useState } from 'react';

/** Each work's thread whose delete waits on its passage being opened. */
const pending = new Map<string, string>();

/**
 * The thread in `workUuid` whose delete waits on its passage being opened.
 * Kept outside the panel: on a phone, opening the passage closes the panel.
 */
export const usePendingDelete = (workUuid: string) => {
  const [uuid, setUuid] = useState(() => pending.get(workUuid));

  const set = useCallback(
    (next?: string) => {
      if (next) pending.set(workUuid, next);
      else pending.delete(workUuid);
      setUuid(next);
    },
    [workUuid],
  );

  return [uuid, set] as const;
};
