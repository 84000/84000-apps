import { z } from 'zod';
import {
  GLOSSARY_INSTANCE_REVIEW_FLAGS,
  GLOSSARY_INSTANCE_REVIEW_FORMAT,
  type GlossaryInstanceReview,
} from '@eightyfourthousand/data-access/ops';

/** What a suggestion or decision may do with a row. */
export const reviewActionSchema = z.enum(['keep', 'remove', 'move']);

const decisionSchema = z.looseObject({
  action: reviewActionSchema,
  entry: z.string().optional(),
  by: z.string().optional(),
  at: z.string().optional(),
  lapsed: z.boolean().optional(),
});

const suggestionSchema = z.looseObject({
  action: reviewActionSchema,
  entry: z.string().optional(),
  reason: z.string().optional(),
});

const entrySchema = z.looseObject({
  uuid: z.string(),
  english: z.string(),
  alternatives: z.array(z.string()),
  tibetan: z.array(
    z.looseObject({
      wylie: z.string().nullable(),
      script: z.string().nullable(),
    }),
  ),
  mode: z.string(),
  status: z.enum(['in_progress', 'done']).nullable(),
});

const rowSchema = z.looseObject({
  id: z.string(),
  passage: z.string(),
  label: z.string().nullable(),
  type: z.string().nullable(),
  start: z.number().int().nonnegative(),
  end: z.number().int().nonnegative(),
  text: z.string(),
  context: z.string(),
  entry: z.string(),
  annotation: z.string().nullable(),
  flags: z.array(z.enum(GLOSSARY_INSTANCE_REVIEW_FLAGS)),
  suggestion: suggestionSchema.optional(),
  decision: decisionSchema.optional(),
  note: z.string().optional(),
});

/**
 * A review document's shape. Unknown fields are kept, so a newer writer's
 * additions survive an older reader's save.
 */
export const glossaryInstanceReviewSchema = z.looseObject({
  formatVersion: z.literal(GLOSSARY_INSTANCE_REVIEW_FORMAT),
  work: z.looseObject({ uuid: z.string().nullable(), toh: z.string() }),
  revision: z.number().int().nonnegative(),
  entries: z.array(entrySchema),
  rows: z.array(rowSchema),
});

/** A document checked as a review, or the reasons it is not one. */
export type ReviewCheck =
  | { review: GlossaryInstanceReview }
  | { problems: string[] };

const MAX_PROBLEMS = 10;

/**
 * Checks a document's shape and its consistency: unique row ids and entry
 * uuids, every row's entry and every move's target among the entries.
 */
export function checkGlossaryInstanceReview(document: unknown): ReviewCheck {
  const parsed = glossaryInstanceReviewSchema.safeParse(document);
  if (!parsed.success) {
    return {
      problems: parsed.error.issues
        .slice(0, MAX_PROBLEMS)
        .map((i) => `${i.path.join('.') || 'document'}: ${i.message}`),
    };
  }
  const review = parsed.data as unknown as GlossaryInstanceReview;
  const problems: string[] = [];
  const entries = new Set<string>();
  for (const entry of review.entries) {
    if (entries.has(entry.uuid)) problems.push(`entry ${entry.uuid} repeats`);
    entries.add(entry.uuid);
  }
  const ids = new Set<string>();
  for (const row of review.rows) {
    if (ids.has(row.id)) problems.push(`row ${row.id} repeats`);
    ids.add(row.id);
    if (!entries.has(row.entry)) {
      problems.push(`row ${row.id} names an unknown entry`);
    }
    for (const [field, value] of [
      ['decision', row.decision],
      ['suggestion', row.suggestion],
    ] as const) {
      if (value?.action === 'move' && !entries.has(value.entry ?? '')) {
        problems.push(`row ${row.id}: a move ${field} needs a known entry`);
      }
    }
  }
  return problems.length
    ? { problems: problems.slice(0, MAX_PROBLEMS) }
    : { review };
}
