'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createBrowserClient,
  hasNoPassageReferences,
  readPassageReferences,
} from '@eightyfourthousand/data-access';

import {
  PassageDeleteDialog,
  type PassageReferencesState,
} from './PassageDeleteDialog';
import type { StackController } from './StackController';
import type { PassageRemovalConfirm as Confirm } from './types';

type Request = {
  title: string;
  count: number;
  state: PassageReferencesState;
  settle: (go: boolean) => void;
};

const titleFor = (controller: StackController, uuids: string[]) => {
  if (uuids.length !== 1) return `Delete ${uuids.length} passages`;
  const label = controller.getMeta(uuids[0])?.label;
  return label ? `Delete passage ${label}` : 'Delete passage';
};

/**
 * Asks before a stack's passages are deleted, when something points at them
 * or the delete asks always, and says what the delete affects.
 */
export const PassageRemovalConfirm = ({
  controller,
}: {
  controller: StackController;
}) => {
  const [request, setRequest] = useState<Request | null>(null);
  // Kept once settled, so the dialog does not go blank as it closes.
  const [shown, setShown] = useState<Request | null>(null);
  const pending = useRef<Request | null>(null);

  useEffect(() => {
    let mounted = true;
    const confirm: Confirm = (uuids, { always = false, current } = {}) =>
      new Promise<boolean>((resolve) => {
        let settled = false;
        const open = (state: PassageReferencesState) => {
          const next: Request = {
            title: titleFor(controller, uuids),
            count: uuids.length,
            state,
            settle: (go) => {
              if (settled) return;
              settled = true;
              pending.current = null;
              setRequest(null);
              resolve(go);
            },
          };
          pending.current = next;
          setRequest(next);
          setShown(next);
        };
        void readPassageReferences({
          client: createBrowserClient(),
          passageUuids: uuids,
        })
          .catch((error: unknown) => ({ error: String(error) }))
          .then((result) => {
            // Asked about only while still wanted: the selection may have
            // moved on while the references were read.
            if (!mounted || current?.() === false) {
              resolve(false);
            } else if ('error' in result) {
              open({ status: 'failed', error: result.error });
            } else if (!always && hasNoPassageReferences(result.data)) {
              resolve(true);
            } else {
              open({ status: 'read', references: result.data });
            }
          });
      });
    const unset = controller.setRemovalConfirm(confirm);
    return () => {
      mounted = false;
      unset();
      pending.current?.settle(false);
    };
  }, [controller]);

  const onDelete = useCallback(() => request?.settle(true), [request]);
  const onClose = useCallback(() => request?.settle(false), [request]);

  return (
    <PassageDeleteDialog
      open={!!request}
      title={shown?.title ?? ''}
      count={shown?.count ?? 1}
      state={shown?.state ?? { status: 'failed', error: '' }}
      onDelete={onDelete}
      onClose={onClose}
    />
  );
};
