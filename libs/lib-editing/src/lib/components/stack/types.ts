import type { Editor, Extensions, JSONContent } from '@tiptap/core';
import type { ComponentType, RefObject } from 'react';
import type { UndoManager, XmlFragment } from 'yjs';
import type { BodyItemType, Passage } from '@eightyfourthousand/data-access';
import type { PassageReference } from '../editor/extensions/Passage/PassageNode.ssr';
import type { GlossaryWork } from './glossary-work';
import type { BeyondPage } from './spine-feed';
import type { StackController } from './StackController';
import type { StackPassageMenuTarget } from './StackPassageMenu';
import {
  blockFromPassage,
  type FocusTarget,
  type PassageMeta,
  type SpineSeed,
  type StackRowKind,
  type WorkDocument,
} from '@eightyfourthousand/lib-doc-model';

/**
 * What a passage needs before its content exists: identity for the spine, the
 * content to seed its document with, and a character count.
 *
 * The count is view state, not model state — the spine deliberately holds no
 * measure of a passage's size, and a virtualized list needs one to estimate
 * row heights for passages it has not hydrated.
 */
export type StackPassageSeed = {
  meta: SpineSeed;
  content: JSONContent[];
  charCount: number;
};

/** A click on a static row, resolved against the editor once it mounts. */
export type StackFocusPoint = { x: number; y: number };

/** Text to select, such as a placeholder that typing should replace. */
export type StackFocusRange = { from: number; to: number };

/**
 * Where to put the caret, widened by what the doc model has no opinion about:
 * a click on a static row, which arrives as viewport coordinates, and a range
 * to select.
 */
export type StackFocusWhere =
  | FocusTarget['where']
  | StackFocusPoint
  | StackFocusRange;

export type StackFocusTarget = {
  uuid: string;
  where: StackFocusWhere;
};

/**
 * A run of whole passages, as the two ends the reader dragged between.
 *
 * Stored as anchor and focus rather than as an ordered range so the direction
 * of the drag survives; spine order decides which is first.
 */
export type StackPassageSelection = {
  anchorUuid: string;
  focusUuid: string;
};

/**
 * The subset of the stack controller the per-editor keymap needs, kept as an
 * interface so the extension module doesn't depend on the controller class.
 */
export type StackKeyboardDelegate = {
  focusRelative: (
    uuid: string,
    direction: -1 | 1,
    where: 'start' | 'end',
  ) => boolean;
  /**
   * Split a passage at the caret, or at `at` — a position in the passage's
   * own document — when the caller has worked out a better place to cut. The
   * new passage takes `type`, or the split one's.
   */
  splitAtSelection: (uuid: string, at?: number, type?: BodyItemType) => boolean;
  /**
   * Add a passage of `type` after `uuid` and its per-Toh variants, rather
   * than splitting, and put the caret at `focus` in it.
   */
  insertPassageAfter: (
    uuid: string,
    type: BodyItemType,
    options?: { content?: JSONContent[]; focus?: StackFocusWhere },
  ) => boolean;
  mergeWithPrevious: (uuid: string) => boolean;
  /** Select whole passages from `uuid` to its neighbour, or one further. */
  extendPassageSelection: (uuid: string, direction: -1 | 1) => boolean;
  undo: () => boolean;
  redo: () => boolean;
};

/** What a bibliography row's editor starts rows through. */
export type BibliographyOutlineDelegate = {
  newBibliographyEntry: (uuid: string) => boolean;
  newBibliographyHeading: (uuid: string, nested?: boolean) => boolean;
};

/** Split a row into the spine's half and the view's half. */
export const stackSeedFromPassage = (passage: Passage): StackPassageSeed => {
  const block = blockFromPassage(passage);
  return {
    meta: {
      uuid: passage.uuid,
      label: passage.label,
      type: passage.type,
      toh: passage.toh,
      sort: passage.sort,
    },
    content: (block.content ?? []) as JSONContent[],
    charCount: passage.content?.length ?? 0,
  };
};

/**
 * Row data a passage's document doesn't hold: the passages referring to it,
 * and its Tibetan source for each Toh it is aligned to.
 */
export type PassageExtras = {
  references?: PassageReference[];
  alignments?: Record<string, { tibetan?: string }>;
};

/**
 * Grows the spine as the reader approaches an end of it.
 *
 * What the controller asks of a feed, whatever entity its rows come from.
 */
export type StackRowFeed = {
  hasMore: boolean;
  maybeExtend: (visibleEnd: number) => boolean;
  /** The page `maybeExtend` started, shared rather than fetched again. */
  extend?: () => Promise<number>;
  /** Characters of text in a passage, for estimating an unhydrated row. */
  contentLength?: (uuid: string) => number | undefined;
  /** Whether the feed stopped short of what the work holds. */
  incomplete?: boolean;
  /** Only a feed that can read backward supplies these. */
  hasMoreBefore?: boolean;
  maybeExtendBefore?: (visibleStart: number) => boolean;
  /** The page `maybeExtendBefore` started, shared rather than fetched again. */
  extendBefore?: () => Promise<number>;
  reveal?: (uuid: string) => Promise<number>;
  revealStart?: () => Promise<void>;
  /** Content past an end of the run, without moving it; null on failure. */
  readBeyond?: (
    direction: 'before' | 'after',
    cursor: string,
  ) => Promise<BeyondPage | null>;
};

export type PassageStackControllerOptions = {
  work: WorkDocument;
  /** Character counts by passage uuid, for estimating unhydrated row heights. */
  charCounts?: Iterable<readonly [string, number]>;
  /**
   * Rows' read-only HTML by uuid, drawn in place of their documents. For rows
   * read as HTML, which a server cannot parse into documents.
   */
  staticHTML?: ReadonlyMap<string, string>;
  /**
   * Grows the spine as the reader approaches the end of it.
   *
   * Optional: a caller holding a complete spine already — the scale harness,
   * and tests — passes none, and the stack simply never asks for more.
   */
  spineFeed?: StackRowFeed;
  /**
   * Reader rather than studio. No row ever mounts an editor, nothing edits the
   * work, and bookmarks show, as `TranslationReader` does. Can be changed
   * later with `setReadOnly`.
   */
  readOnly?: boolean;
  /**
   * Drawn by a server first. What only the browser knows, such as bookmarks,
   * is then read after mount, so the browser's first render matches the
   * server's.
   */
  serverRendered?: boolean;
  /**
   * Names this view's hydration window on the work.
   *
   * Views over one work scroll independently, and the work hydrates the union
   * of their windows — so two controllers sharing a key would release each
   * other's documents, which is the whole thing the key prevents.
   */
  windowKey?: string;
  /**
   * Draw only this tab's passages.
   *
   * One work, one spine, one undo history — but a view per panel, because
   * that is what the editor draws. Omitted, the view is the whole spine.
   */
  tab?: string;
  /** Loaded passages' row data beyond their content, as the loader records it. */
  extras?: ReadonlyMap<string, PassageExtras>;
  /**
   * What the rows are. Bibliography rows are edited in place: they are
   * never split, merged or deleted here. Defaults to passages.
   */
  rows?: StackRows;
  /**
   * A row's static HTML from its document. Defaults to the reader's passage
   * renderer; rows of another entity, with markup that renderer drops, pass
   * their own.
   */
  renderRow?: (doc: JSONContent) => string;
  /** The glossary whose entries the rows are, for glossary rows. */
  glossary?: GlossaryWork;
};

/** What a live row's editor is bound to. */
export type StackEditorBinding = {
  uuid: string;
  fragment: XmlFragment;
  undoManager: UndoManager;
  delegate: StackKeyboardDelegate;
  /** The tab the editor's view draws; undefined for a view of the whole spine. */
  tab?: string;
};

/** A live row's editor, as `PassageStack` draws one. */
export type StackPassageEditorProps = {
  controller: StackController;
  meta: PassageMeta;
  focused: boolean;
  selected?: boolean;
  /** Whether the row shows a handle to move it. */
  movable?: boolean;
  /** The Tibetan source, in Compare; undefined outside it. */
  tibetan?: string;
  /** The Compare column's top margin, from the passage's first block. */
  tibetanLead?: string;
};

/** The editing controls `PassageStack` draws once for a whole stack. */
export type StackEditingMenusProps = {
  controller: StackController;
  /** The focused row's editor, when this copy of the stack holds it. */
  editor: Editor | null;
  /** The row whose label menu is open. */
  target: StackPassageMenuTarget | null;
  /** The stack's root container, for read-only selection menus. */
  containerRef?: RefObject<HTMLDivElement | null>;
  onClose: () => void;
};

/**
 * Everything a stack needs to edit, and a reader does not.
 *
 * A view is handed this rather than importing it so that a reader's module
 * graph holds no editor: no live-editor component, no menus, and no
 * collaboration or y-sync plugin. `PassageStackController` supplies it;
 * `StackController` alone is read-only.
 */
export type StackEditing = {
  /**
   * The transaction origin a live editor writes under, which the passage
   * undo managers track as the user's typing.
   */
  textOrigin: unknown;
  passageExtensions: (binding: StackEditorBinding) => Extensions;
  bibliographyExtensions: (
    binding: StackEditorBinding & {
      kind: StackRowKind;
      /** Starts rows; without it, rows are edited in place. */
      outline?: BibliographyOutlineDelegate;
    },
  ) => Extensions;
  glossaryExtensions: (binding: StackEditorBinding) => Extensions;
  PassageEditor: ComponentType<StackPassageEditorProps>;
  Menus: ComponentType<StackEditingMenusProps>;
};

/** A view with, or without, the means to edit. */
export type StackControllerOptions = PassageStackControllerOptions & {
  /** Without it, the view is read-only whatever `readOnly` says. */
  editing?: StackEditing;
};

/** The entity a stack's rows are. */
export type StackRows = 'passages' | 'bibliography' | 'glossary';

/** How a delete is asked about. */
export type PassageRemovalOptions = {
  /** Ask even when nothing points at the passages. */
  always?: boolean;
  /**
   * Whether the delete is still wanted once its references are read: the
   * selection may have moved on meanwhile. Nothing is asked when it is not.
   */
  current?: () => boolean;
};

/**
 * Asks whether passages may be deleted. Only a delete that would leave
 * references is asked about, unless `always`.
 */
export type PassageRemovalConfirm = (
  uuids: string[],
  options?: PassageRemovalOptions,
) => Promise<boolean>;

/**
 * Scrolls one mounted view of a stack to a row. `settle` holds the row in
 * place while the rows around it load and take their real heights.
 */
export type StackScrollHandler = (
  index: number,
  options?: { settle?: boolean },
) => void;
