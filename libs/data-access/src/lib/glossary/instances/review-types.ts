/** The session stage that holds a work's glossary-instance review. */
export const GLOSSARY_INSTANCE_REVIEW_STAGE = 'glossary-instances';

/** The review document's format version. */
export const GLOSSARY_INSTANCE_REVIEW_FORMAT = 1;

/** The review document's file name for a work. */
export const glossaryInstanceReviewFile = (toh: string) =>
  `${toh}_glossary-instances.json`;

/** The flags a review row may carry, in the order they are listed. */
export const GLOSSARY_INSTANCE_REVIEW_FLAGS = [
  'tibetan-not-found',
  'not-aligned',
  'shared-span',
  'proper-lowercase',
  'compound',
  'foreign',
  'endnote',
  'front-back',
] as const;

/** A check a review row failed. */
export type GlossaryInstanceReviewFlag =
  (typeof GLOSSARY_INSTANCE_REVIEW_FLAGS)[number];

/** What a suggestion or decision does with a row. */
export type GlossaryInstanceReviewAction = 'keep' | 'remove' | 'move';

/** An entry's review status. */
export type GlossaryInstanceReviewStatus = null | 'in_progress' | 'done';

/** One Tibetan name of an entry. */
export interface GlossaryInstanceReviewTibetan {
  wylie: string | null;
  script: string | null;
}

/** A glossary entry of the work under review. */
export interface GlossaryInstanceReviewEntry {
  uuid: string;
  english: string;
  alternatives: string[];
  tibetan: GlossaryInstanceReviewTibetan[];
  /** `match` or `marked`. */
  mode: string;
  status: GlossaryInstanceReviewStatus;
}

/** The agent's suggestion for a row. */
export interface GlossaryInstanceReviewSuggestion {
  action: GlossaryInstanceReviewAction;
  /** The target entry's uuid, for a move. */
  entry?: string;
  reason?: string;
}

/** The editor's decision on a row. */
export interface GlossaryInstanceReviewDecision {
  action: GlossaryInstanceReviewAction;
  /** The target entry's uuid, for a move. */
  entry?: string;
  by?: string;
  at?: string;
  /**
   * The passage text at the row's span changed after the decision, so the
   * row counts as not yet decided.
   */
  lapsed?: boolean;
}

/** One instance or match of an entry at a span of a passage. */
export interface GlossaryInstanceReviewRow {
  /** `<passage uuid>:<start>:<end>:<entry uuid>`. */
  id: string;
  /** The passage's uuid. */
  passage: string;
  label: string | null;
  type: string | null;
  start: number;
  end: number;
  /** The passage's stored text at the span. */
  text: string;
  context: string;
  /** The entry's uuid. */
  entry: string;
  /** The existing instance's uuid; null for a new match. */
  annotation: string | null;
  flags: GlossaryInstanceReviewFlag[];
  suggestion?: GlossaryInstanceReviewSuggestion;
  decision?: GlossaryInstanceReviewDecision;
  note?: string;
}

/** A work's glossary-instance review document. */
export interface GlossaryInstanceReview {
  formatVersion: number;
  work: { uuid: string | null; toh: string };
  revision: number;
  entries: GlossaryInstanceReviewEntry[];
  rows: GlossaryInstanceReviewRow[];
}

/** A row's id. */
export const glossaryInstanceRowId = (
  passage: string,
  start: number,
  end: number,
  entry: string,
) => `${passage}:${start}:${end}:${entry}`;

/** Whether the editor has decided a row: it has a decision that has not lapsed. */
export const isGlossaryInstanceRowDecided = (row: GlossaryInstanceReviewRow) =>
  !!row.decision && !row.decision.lapsed;
