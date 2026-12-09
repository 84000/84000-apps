import type { WorkDocument } from '@eightyfourthousand/lib-doc-model';

import { dropHeldMarks } from './held-marks';

/**
 * Take a comment thread's anchors off every row a work holds, rows outside the
 * DOM included, so their next save removes them. `load` names passages to
 * bring into memory first, for anchors the work does not hold yet.
 *
 * Returns the passages in `load` that could not be brought in where a save
 * would reach them, and then changes nothing: their marks would outlive the
 * thread. Empty on success.
 */
export const removeStackCommentAnchors = async (
  work: WorkDocument,
  comment: string,
  load: string[] = [],
) => {
  if (load.length) await work.store.hydrateMany(load);
  const unreachable = load.filter(
    (uuid) => !work.store.has(uuid) || work.spine.indexOf(uuid) < 0,
  );
  if (unreachable.length) return unreachable;
  dropHeldMarks(
    work,
    (mark) => mark.type === 'comment' && mark.attrs?.comment === comment,
    'edit',
  );
  return [];
};
