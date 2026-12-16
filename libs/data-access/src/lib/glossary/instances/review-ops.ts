import type { RemoveAnnotationEdit } from '../../passage/edit-types';
import {
  buildInstanceEdits,
  chunkEdits,
  type GlossaryInstanceEdit,
} from './edits';
import type { GlossaryInstanceCandidate } from './find';
import {
  GLOSSARY_INSTANCE_REVIEW_FORMAT,
  isGlossaryInstanceRowDecided,
  type GlossaryInstanceReview,
  type GlossaryInstanceReviewRow,
} from './review-types';

/** An edit the review's decisions produce for `apply-work-edits`. */
export type GlossaryInstanceReviewEdit =
  | GlossaryInstanceEdit
  | RemoveAnnotationEdit;

/** What the review's decisions come to. */
export interface GlossaryInstanceReviewOps {
  /** The edits, a passage's together, removals before additions at a span. */
  edits: GlossaryInstanceReviewEdit[];
  adds: number;
  removes: number;
  /** Rows the editor has decided, lapsed decisions not counted. */
  decided: number;
  /** Rows with no decision, or a lapsed one. */
  undecided: number;
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Rows in a fixed order: passage, span, entry, so input order never matters. */
const byPosition = (
  a: GlossaryInstanceReviewRow,
  b: GlossaryInstanceReviewRow,
) =>
  compare(a.passage, b.passage) ||
  a.start - b.start ||
  a.end - b.end ||
  compare(a.entry, b.entry) ||
  compare(a.id, b.id);

/** The entry a decided row should be linked to, or null for none. */
function linkedEntry(row: GlossaryInstanceReviewRow): string | null {
  const d = row.decision;
  if (!d || d.action === 'remove') return null;
  if (d.action === 'keep') return row.entry;
  if (!d.entry) throw new Error(`Row ${row.id}: a move names no entry`);
  return d.entry;
}

/**
 * The edits that carry out the editor's decisions in a review document. Only
 * decided rows give edits: a kept new match is added, a removed instance is
 * removed, and a move removes the instance (when there is one) and adds the
 * target entry at the same span. Undecided rows, lapsed decisions and
 * suggestions give nothing. The result does not depend on the order of rows or
 * on fields the edits do not read.
 */
export function buildGlossaryInstanceReviewOps(
  review: GlossaryInstanceReview,
): GlossaryInstanceReviewOps {
  if (review.formatVersion !== GLOSSARY_INSTANCE_REVIEW_FORMAT)
    throw new Error(
      `Unknown review format ${review.formatVersion}; expected ${GLOSSARY_INSTANCE_REVIEW_FORMAT}`,
    );
  const entries = new Set(review.entries.map((e) => e.uuid));
  const rows = [...review.rows].sort(byPosition);
  const decided = rows.filter(isGlossaryInstanceRowDecided);

  const spanKey = (
    passage: string,
    start: number,
    end: number,
    entry: string,
  ) => `${passage}:${start}:${end}:${entry}`;
  // Instances that stay linked: an addition for one of these would duplicate it.
  const staying = new Set(
    rows
      .filter(
        (r) =>
          r.annotation !== null &&
          !(isGlossaryInstanceRowDecided(r) && linkedEntry(r) !== r.entry),
      )
      .map((r) => spanKey(r.passage, r.start, r.end, r.entry)),
  );

  const removals = new Map<string, RemoveAnnotationEdit>();
  const additions = new Map<string, GlossaryInstanceCandidate>();
  for (const row of decided) {
    const target = linkedEntry(row);
    if (target !== null && !entries.has(target))
      throw new Error(`Row ${row.id}: entry ${target} is not in the review`);
    if (row.annotation !== null && target !== row.entry)
      removals.set(row.annotation, {
        op: 'remove-annotation',
        passageUuid: row.passage,
        annotationUuid: row.annotation,
      });
    if (target === null || (row.annotation !== null && target === row.entry))
      continue;
    const key = spanKey(row.passage, row.start, row.end, target);
    if (staying.has(key) || additions.has(key)) continue;
    additions.set(key, {
      id: key,
      passage: row.passage,
      label: row.label,
      start: row.start,
      end: row.end,
      text: row.text,
      term: target,
      form: row.text,
      flags: [],
      context: row.context,
    });
  }

  const { edits: adds } = buildInstanceEdits(
    [...additions.values()],
    review.entries.map((e) => ({ uuid: e.uuid, anchor: e.uuid })),
  );
  const passages = new Set([
    ...[...removals.values()].map((e) => e.passageUuid),
    ...adds.map((e) => e.passageUuid),
  ]);
  const edits = [...passages]
    .sort(compare)
    .flatMap((p) => [
      ...[...removals.values()].filter((e) => e.passageUuid === p),
      ...adds.filter((e) => e.passageUuid === p),
    ]);
  return {
    edits,
    adds: adds.length,
    removes: removals.size,
    decided: decided.length,
    undecided: rows.length - decided.length,
  };
}

/**
 * The review's edits in batches of at most `chunk` (50), a passage's edits in
 * one batch. Only a passage with more edits than `chunk` gets a larger batch,
 * of its own.
 */
export function chunkGlossaryInstanceReviewOps(
  ops: GlossaryInstanceReviewOps,
  chunk = 50,
): GlossaryInstanceReviewEdit[][] {
  const batches: GlossaryInstanceReviewEdit[][] = [];
  let batch: GlossaryInstanceReviewEdit[] = [];
  // One-edit chunks split at every passage, so each group is one passage.
  for (const group of chunkEdits(ops.edits, 1)) {
    if (batch.length && batch.length + group.length > chunk) {
      batches.push(batch);
      batch = [];
    }
    batch.push(...group);
  }
  if (batch.length) batches.push(batch);
  return batches;
}
