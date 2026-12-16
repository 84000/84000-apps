import {
  isGlossaryInstanceRowDecided,
  type GlossaryInstanceReview,
  type GlossaryInstanceReviewAction,
  type GlossaryInstanceReviewEntry,
  type GlossaryInstanceReviewFlag,
  type GlossaryInstanceReviewRow,
} from './review-types';

/** A named filter of the review: of rows, or of entries. */
export type GlossaryInstanceReviewView =
  | {
      name: string;
      of: 'rows';
      matches: (row: GlossaryInstanceReviewRow) => boolean;
    }
  | {
      name: string;
      of: 'entries';
      matches: (
        entry: GlossaryInstanceReviewEntry,
        rows: ReadonlySet<string>,
      ) => boolean;
    };

const flagged = (
  name: string,
  flag: GlossaryInstanceReviewFlag,
): GlossaryInstanceReviewView => ({
  name,
  of: 'rows',
  matches: (row) => row.flags.includes(flag),
});

/** The review's views, in the order they are offered. */
export const GLOSSARY_INSTANCE_REVIEW_VIEWS: readonly GlossaryInstanceReviewView[] =
  [
    flagged('Tibetan not found', 'tibetan-not-found'),
    flagged('Shared span', 'shared-span'),
    {
      name: 'Entries with no instances',
      of: 'entries',
      matches: (entry, withRows) => !withRows.has(entry.uuid),
    },
    flagged('Proper name in lowercase', 'proper-lowercase'),
    flagged('In a compound', 'compound'),
    flagged('Foreign', 'foreign'),
    flagged('Endnotes', 'endnote'),
    flagged('Front / back matter', 'front-back'),
    flagged('Not aligned', 'not-aligned'),
    {
      name: 'Not yet decided',
      of: 'rows',
      matches: (row) => !isGlossaryInstanceRowDecided(row),
    },
  ];

/** What a view shows: row ids, or entry uuids. */
export function glossaryInstanceViewItems(
  review: GlossaryInstanceReview,
  view: GlossaryInstanceReviewView,
): string[] {
  if (view.of === 'rows')
    return review.rows.filter(view.matches).map((r) => r.id);
  const withRows = new Set(review.rows.map((r) => r.entry));
  return review.entries
    .filter((e) => view.matches(e, withRows))
    .map((e) => e.uuid);
}

/** Each view's count, by view name. */
export const glossaryInstanceViewCounts = (
  review: GlossaryInstanceReview,
): Record<string, number> =>
  Object.fromEntries(
    GLOSSARY_INSTANCE_REVIEW_VIEWS.map((v) => [
      v.name,
      glossaryInstanceViewItems(review, v).length,
    ]),
  );

/** A review's counts: no row text, so they may be shown to a model. */
export interface GlossaryInstanceReviewCounts {
  rows: number;
  entries: number;
  decided: number;
  undecided: number;
  /** Decided rows by action. */
  decisions: Record<GlossaryInstanceReviewAction, number>;
  /** Rows carrying a suggestion. */
  suggested: number;
  /** Each view's count, by view name. */
  views: Record<string, number>;
}

/** Counts rows, decisions, suggestions and each view of a review. */
export function glossaryInstanceReviewCounts(
  review: GlossaryInstanceReview,
): GlossaryInstanceReviewCounts {
  const decisions: Record<GlossaryInstanceReviewAction, number> = {
    keep: 0,
    remove: 0,
    move: 0,
  };
  let suggested = 0;
  for (const row of review.rows) {
    if (row.suggestion) suggested++;
    if (row.decision && isGlossaryInstanceRowDecided(row)) {
      decisions[row.decision.action]++;
    }
  }
  const decided = decisions.keep + decisions.remove + decisions.move;
  return {
    rows: review.rows.length,
    entries: review.entries.length,
    decided,
    undecided: review.rows.length - decided,
    decisions,
    suggested,
    views: glossaryInstanceViewCounts(review),
  };
}
