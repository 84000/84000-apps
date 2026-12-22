import type {
  BodyItemType,
  TohokuCatalogEntry,
} from '@eightyfourthousand/data-access';

/**
 * Where a passage is surfaced: which panel, and which tab within it.
 *
 * Both come from `data-access`'s `panelAndTabForContentType`, which is the
 * layout model the reader and editor already use — `PANEL_FOR_CONTENT_SECTION`
 * and `TAB_FOR_CONTENT_SECTION`, with `*Header` types folded into the section
 * they introduce.
 *
 * Tab is the useful grain, and the reason this is not a coarser three-way
 * front/body/back split: `abbreviations` and `endnotes` share the right panel
 * but are separate tabs fetched by separate queries, so any grouping that
 * cannot tell them apart makes one of them unreachable.
 *
 * Plain strings rather than a union because that is what the layout constants
 * are — `Partial<Record<PanelContentType, string>>`. Inventing a union here
 * would be a second list to keep in step with them.
 */
export type PassagePlacement = {
  /** `'main'` or `'right'` — which column shows this passage. */
  panel: string;
  /** `'front'`, `'translation'`, `'endnotes'`, `'abbreviations'`, … */
  tab: string;
};

/** The row types of a bibliography: a section heading, and an entry. */
export const BIBLIOGRAPHY_ROW_TYPES = [
  'bibliographyHeader',
  'bibliography',
] as const;

export type BibliographyRowType = (typeof BIBLIOGRAPHY_ROW_TYPES)[number];

/** The row type of a glossary: one entry per row, with no headings. */
export const GLOSSARY_ROW_TYPE = 'glossary';

export type GlossaryRowType = typeof GLOSSARY_ROW_TYPE;

/**
 * What a spine row is: a passage's body item type, or another entity's row
 * type. The `*Header` convention holds for both, so placement and kind are
 * derived the same way.
 */
export type StackRowType = BodyItemType | BibliographyRowType | GlossaryRowType;

/** Whether a row heads a section or sits under one. */
export type StackRowKind = 'heading' | 'entry';

/** A row's kind, from its type. */
export const rowKindOf = (type: StackRowType): StackRowKind =>
  type.endsWith('Header') ? 'heading' : 'entry';

/**
 * What a passage's label is apart from the unsaved passages around it, for
 * deleting one of those to go back to.
 */
export type LabelBase = {
  /**
   * Its stored label. Empty once a change the next save
   * renumbers for, such as deleting a saved passage, relabelled it: it then
   * follows the passage before it. Absent for a passage not saved yet.
   */
  stored?: string;
  /** What `stored` was before undoing a saved change emptied it, for redo. */
  was?: string;
  /** The label given by hand since the last save. */
  given?: string;
  /** The label it had before that, which places it in its series. */
  slot?: string;
};

/**
 * Everything about a passage that is *not* its content.
 *
 * This is what the spine holds. It is deliberately the whole of a passage's
 * identity: a consumer can order, label, filter and render a table of contents
 * for a work of any size while holding zero passage documents in memory.
 */
export type PassageMeta = {
  uuid: string;
  label: string;
  type: StackRowType;
  toh?: TohokuCatalogEntry;
  /**
   * The row's stored `sort`. Sparse, and only meaningful across the whole
   * work, so a spine holding part of one cannot derive it from position.
   * Absent for a passage created locally and not yet saved.
   */
  sort?: number;
  /** What its label is apart from the unsaved passages around it. */
  labelBase?: LabelBase;
  /** The row this one nests under, such as an entry's heading. */
  parent?: string;
  /** Nesting depth below the top level. Absent means zero. */
  depth?: number;
} & PassagePlacement;

/** A passage's position and identity, as read back from the spine. */
export type SpineEntry = PassageMeta & {
  /** Zero-based position in the work. */
  index: number;
};

/**
 * A half-open range of spine positions.
 *
 * Used for hydration windows: `[start, end)`, clamped by the spine to its own
 * bounds so a caller can ask for a window around a scroll position without
 * first checking how long the work is.
 */
export type SpineRange = {
  start: number;
  end: number;
};

/**
 * The structural operations, as recorded in the command log.
 *
 * Every one of these touches the spine, and all but `reorder` touch passage
 * documents as well. Text edits are not here — they live in each passage's own
 * Yjs history and never enter this log.
 */
export type StructuralOpKind =
  | 'split'
  | 'merge'
  | 'insert'
  | 'delete'
  | 'reorder'
  | 'nest'
  | 'label'
  | 'type';

/**
 * Where to put the caret after an operation is undone or redone.
 *
 * The doc model has no view, so this is data rather than an action: the
 * consumer that owns editors reads it off the command and focuses accordingly.
 */
export type FocusTarget = {
  uuid: string;
  /** A ProseMirror position within the passage, or one of its ends. */
  where: 'start' | 'end' | number;
};

/** One label rewritten by renumbering, with both values. */
export type LabelChange = {
  uuid: string;
  from: string;
  to: string;
  /**
   * What the label rests on before and after, when that changed too, and the
   * count of saves sent when it did.
   */
  own?: { from?: LabelBase; to?: LabelBase; round: number; byHand?: boolean };
};

/** A passage's type changed by an operation. */
export type TypeChange = {
  uuid: string;
  from: StackRowType;
  to: StackRowType;
};

/** A row's parent changed by an operation. Absent means the top level. */
export type ParentChange = {
  uuid: string;
  from?: string;
  to?: string;
};

/** Where a row sits in an outline: its label and what it nests under. */
export type RowPlace = {
  label: string;
  parent?: string;
  /** Absent means zero. */
  depth?: number;
};

/**
 * Derives every row's place from the spine, for rows numbered by position
 * rather than by a stored label.
 */
export type RowOutline = (entries: SpineEntry[]) => Map<string, RowPlace>;
