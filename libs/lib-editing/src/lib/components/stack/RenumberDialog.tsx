'use client';

import { useEffect, useState } from 'react';
import {
  Button,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@eightyfourthousand/design-system';
import {
  labelDepth,
  type LabelChange,
} from '@eightyfourthousand/lib-doc-model';

import type { StackController } from './StackController';

type State =
  | { status: 'loading' }
  | { status: 'failed' }
  | { status: 'ready'; changes: LabelChange[] };

const range = (first: string, last: string) =>
  first === last ? first : `${first}–${last}`;

/** What a renumbering changes, by the ends of the series it renumbers. */
const summaryOf = (changes: LabelChange[]) => {
  if (!changes.length) return 'The numbering from here on is already in order.';
  const depth = Math.min(...changes.map(({ from }) => labelDepth(from)));
  const series = changes.filter(({ from }) => labelDepth(from) === depth);
  const first = series[0];
  const last = series[series.length - 1];
  const becomes = `${series.length === 1 ? 'becomes' : 'become'} ${range(first.to, last.to)}`;
  const count = `${changes.length} ${changes.length === 1 ? 'passage' : 'passages'}`;
  return `${range(first.from, last.from)} ${becomes} (${count}).`;
};

const messageFor = (state: State) => {
  if (state.status === 'loading') return 'Reading the passages that follow…';
  if (state.status === 'failed') {
    return 'The passages that follow could not all be read, so nothing was changed. Reload and try again.';
  }
  return summaryOf(state.changes);
};

/**
 * Says what renumbering a series from a passage changes, and does it once
 * confirmed. Loads the rest of the series first.
 */
export const RenumberDialog = ({
  controller,
  uuid,
  label,
  close,
}: {
  controller: StackController;
  uuid: string;
  label: string;
  close: () => void;
}) => {
  const [state, setState] = useState<State>({ status: 'loading' });

  useEffect(() => {
    let mounted = true;
    let reading = false;
    const read = async () => {
      reading = true;
      setState({ status: 'loading' });
      const loaded = await controller
        .loadSeries(uuid)
        .catch((error: unknown) => {
          console.error('Failed to load a series to renumber:', error);
          return false;
        });
      reading = false;
      if (!mounted) return;
      const plan = loaded ? controller.work.renumberingFrom(uuid) : null;
      setState(
        plan
          ? { status: 'ready', changes: plan.changes }
          : { status: 'failed' },
      );
    };
    void read();
    // An undo behind the dialog can change what it says, or need more loaded.
    const unobserve = controller.work.spine.observe(() => {
      if (!reading) void read();
    });
    return () => {
      mounted = false;
      unobserve();
    };
  }, [controller, uuid]);

  const changes = state.status === 'ready' && state.changes.length > 0;

  return (
    <DialogContent className="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>Renumber from {label}</DialogTitle>
        <DialogDescription role="status">{messageFor(state)}</DialogDescription>
      </DialogHeader>
      <DialogFooter>
        <Button variant="outline" onClick={close}>
          {changes || state.status === 'loading' ? 'Cancel' : 'Close'}
        </Button>
        {changes && (
          <Button
            onClick={() => {
              close();
              controller.work.renumberFrom(uuid);
            }}
          >
            Renumber
          </Button>
        )}
      </DialogFooter>
    </DialogContent>
  );
};
