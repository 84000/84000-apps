import type { WorkDocument } from '@eightyfourthousand/lib-doc-model';

import { dropHeldMarks } from './held-marks';

/**
 * Brings `load` into a work's memory, for anchors the work does not hold yet.
 * Returns those that could not be brought in where a save would reach them.
 */
const reachStackRows = async (work: WorkDocument, load: string[]) => {
  if (load.length) await work.store.hydrateMany(load);
  return load.filter(
    (uuid) => !work.store.has(uuid) || work.spine.indexOf(uuid) < 0,
  );
};

/**
 * Take a comment thread's anchors off every row a work holds, rows outside the
 * DOM included. As `'edit'`, the next save removes them; as `'adjustment'`,
 * the server already deleted them, so held documents stay clean and forget
 * those anchor uuids.
 */
const removeStackCommentAnchors = (
  work: WorkDocument,
  comment: string,
  as: 'edit' | 'adjustment' = 'edit',
) => {
  const removedByDoc = new Map<string, string[]>();
  if (as === 'adjustment') {
    work.store.held().forEach((uuid) => {
      const doc = work.store.peek(uuid);
      if (!doc) return;
      const uuids: string[] = [];
      doc.toNode().descendants((node) => {
        for (const mark of node.marks) {
          if (
            mark.type.name === 'comment' &&
            mark.attrs?.comment === comment &&
            typeof mark.attrs?.uuid === 'string'
          ) {
            uuids.push(mark.attrs.uuid);
          }
        }
      });
      if (uuids.length) removedByDoc.set(uuid, uuids);
    });
  }
  dropHeldMarks(
    work,
    (mark) => mark.type === 'comment' && mark.attrs?.comment === comment,
    as,
  );
  removedByDoc.forEach((uuids, docUuid) => {
    const doc = work.store.peek(docUuid);
    uuids.forEach((annUuid) => doc?.removeKnownCommentAnnotation(annUuid));
  });
};

/**
 * Take a comment thread's anchors off every row `works` hold, after bringing
 * in the rows `load` names for each work. A work that is missing cannot bring
 * its rows in.
 *
 * Every anchor must be reachable before any is touched. Returns the rows that
 * were not, and then changes nothing, so a thread kept for a second try has
 * lost none of its marks. Empty on success.
 */
export const removeWorksCommentAnchors = async (
  comment: string,
  works: WorkDocument[],
  load: [WorkDocument | undefined, string[]][],
  as: 'edit' | 'adjustment' = 'edit',
) => {
  const unreachable = (
    await Promise.all(
      load.map(([work, uuids]) => (work ? reachStackRows(work, uuids) : uuids)),
    )
  ).flat();
  if (unreachable.length) return unreachable;
  works.forEach((each) => removeStackCommentAnchors(each, comment, as));
  return [];
};
