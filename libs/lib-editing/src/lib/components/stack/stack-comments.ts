import type { WorkDocument } from '@eightyfourthousand/lib-doc-model';

import { dropHeldMarks } from './held-marks';

/**
 * Take a comment thread's anchors off every row a work holds, rows outside the
 * DOM included, so their next save removes them. `load` names passages to
 * bring into memory first, for anchors the work does not hold yet.
 *
 * False, and nothing changed, when a passage in `load` could not be brought
 * in where a save would reach it: its mark would outlive the thread.
 */
export const removeStackCommentAnchors = async (
  work: WorkDocument,
  comment: string,
  load: string[] = [],
) => {
  if (load.length) await work.store.hydrateMany(load);
  const reachable = load.every(
    (uuid) => work.store.has(uuid) && work.spine.indexOf(uuid) >= 0,
  );
  if (!reachable) return false;
  dropHeldMarks(
    work,
    (mark) => mark.type === 'comment' && mark.attrs?.comment === comment,
    'edit',
  );
  return true;
};
