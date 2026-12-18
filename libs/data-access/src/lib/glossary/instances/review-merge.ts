import { reviewApplies } from './checks';
import type { GlossaryInstancePassage } from './find';
import { sortGlossaryInstanceRows } from './review';
import type {
  GlossaryInstanceReview,
  GlossaryInstanceReviewDecision,
  GlossaryInstanceReviewRow,
} from './review-types';

/** What merging an earlier review into a new one carried and changed. */
export interface GlossaryInstanceReviewMerge {
  review: GlossaryInstanceReview;
  /** Rows that took a suggestion, decision or note from the earlier review. */
  carried: number;
  /** Decisions marked lapsed in this merge. */
  lapsed: number;
  /** Earlier rows kept though the new snapshot has no such row. */
  kept: number;
}

/** A decision marked lapsed. */
const lapse = (
  d: GlossaryInstanceReviewDecision,
): GlossaryInstanceReviewDecision => ({ ...d, lapsed: true });

/**
 * Carry an earlier review's suggestions, decisions, notes and entry statuses
 * into a review built from a newer snapshot, by row id and entry uuid.
 *
 * A decision lapses when the passage text at its row's span is no longer the
 * row's `text`. An earlier row the new review lacks is kept when it was
 * removed by decision and its text is unchanged (it stays removed), or when
 * its decision lapses (it shows as not yet decided), unless its entry is gone;
 * other earlier rows are dropped.
 */
export function mergeGlossaryInstanceReview(
  next: GlossaryInstanceReview,
  previous: GlossaryInstanceReview,
  passages: GlossaryInstancePassage[],
): GlossaryInstanceReviewMerge {
  const before = new Map(previous.rows.map((r) => [r.id, r]));
  const passageBy = new Map(passages.map((p) => [p.uuid, p]));
  let carried = 0;
  let lapsed = 0;
  let kept = 0;

  const rows: GlossaryInstanceReviewRow[] = next.rows.map((row) => {
    const old = before.get(row.id);
    if (!old) return row;
    before.delete(row.id);
    const out: GlossaryInstanceReviewRow = { ...row };
    if (old.suggestion) out.suggestion = old.suggestion;
    if (old.note !== undefined) out.note = old.note;
    if (old.decision) {
      const stale = !old.decision.lapsed && old.text !== row.text;
      if (stale) lapsed += 1;
      out.decision = stale ? lapse(old.decision) : old.decision;
    }
    if (out.suggestion || out.decision || out.note !== undefined) carried += 1;
    return out;
  });

  const entries = new Set(next.entries.map((e) => e.uuid));
  for (const old of before.values()) {
    const { decision } = old;
    // An entry no longer in the glossary has no row to show or edit.
    if (!decision || !entries.has(old.entry)) continue;
    const holds = reviewApplies(
      passageBy.get(old.passage),
      old.start,
      old.end,
      old.text,
    );
    if (!decision.lapsed && holds && decision.action === 'remove') {
      // Its instance is gone or was never made: nothing is left to remove.
      rows.push({ ...old, annotation: null });
    } else if (decision.lapsed || !holds) {
      if (!decision.lapsed) lapsed += 1;
      rows.push({ ...old, decision: lapse(decision) });
    } else {
      continue;
    }
    kept += 1;
    carried += 1;
  }

  const status = new Map(previous.entries.map((e) => [e.uuid, e.status]));
  return {
    review: {
      ...next,
      revision: previous.revision,
      entries: next.entries.map((e) => ({
        ...e,
        status: status.get(e.uuid) ?? e.status,
      })),
      rows: sortGlossaryInstanceRows(
        rows,
        new Map(passages.map((p, i) => [p.uuid, i])),
        new Map(next.entries.map((e, i) => [e.uuid, i])),
      ),
    },
    carried,
    lapsed,
    kept,
  };
}
