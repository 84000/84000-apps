import type { WorkDocument } from '@eightyfourthousand/lib-doc-model';

import { dropHeldMarks } from './held-marks';

/**
 * Take a comment thread's anchors off every row a work holds, rows outside the
 * DOM included, so their next save removes them. `load` names passages to
 * bring into memory first, for anchors the work does not hold yet.
 */
export const removeStackCommentAnchors = async (
  work: WorkDocument,
  comment: string,
  load: string[] = [],
) => {
  if (load.length) await work.store.hydrateMany(load);
  dropHeldMarks(
    work,
    (mark) => mark.type === 'comment' && mark.attrs?.comment === comment,
    'edit',
  );
};
