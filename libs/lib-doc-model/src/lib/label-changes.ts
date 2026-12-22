import type { LabelChange } from './types';

/**
 * Collapse repeated label changes for one passage into a single change.
 *
 * An operation that removes and inserts in the same breath renumbers the run
 * twice, so a passage can appear in both batches. Undo applies each change's
 * `from` independently, so a passage listed twice would be restored to the
 * intermediate label rather than the one it started with: keep the first
 * `from` and the last `to`, and drop whatever ends where it began.
 */
export const collapseLabelChanges = (changes: LabelChange[]): LabelChange[] => {
  const merged = new Map<string, LabelChange>();
  changes.forEach((change) => {
    const seen = merged.get(change.uuid);
    if (!seen) {
      merged.set(change.uuid, { ...change });
      return;
    }
    seen.to = change.to;
    if (change.own) {
      seen.own = { from: (seen.own ?? change.own).from, to: change.own.to };
    }
  });
  return [...merged.values()].filter(
    ({ from, to, own }) => from !== to || own?.from !== own?.to,
  );
};
