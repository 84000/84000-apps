import type {
  AnnotationDTOContent,
  AnnotationDTOType,
  BodyItemType,
  PassageRowDTO,
  TohokuCatalogEntry,
} from '../../types';
import type { PassageReferences } from '../references';

/**
 * A passage whose label the server changed while renumbering a series, rather
 * than because the client sent new content for it. The editor holds only a
 * window of a series, so these are mostly passages it never loaded; it needs
 * them to refresh the labels cached in `endNoteLink` marks without a reload.
 */
export type RenumberedPassageRow = {
  uuid: string;
  label: string;
};

/**
 * A label to store on a passage the save does not otherwise write. `from` is
 * the label it was loaded with, for the save to be refused if another has
 * been stored since; without it the label is stored regardless.
 */
export type PassageRelabel = {
  uuid: string;
  label: string;
  from?: string;
};

export type SavedPassageRow = {
  uuid: string;
  workUuid: string;
  content: string;
  label: string;
  sort: number;
  type: BodyItemType;
  xmlId: string | null;
  toh: TohokuCatalogEntry | null;
};

/**
 * The version each passage was read at, by uuid, for a save to check before it
 * writes: null for a passage expected not to exist yet.
 */
export type ExpectedVersions = Record<string, number | null>;

/**
 * A passage's version before and after a save: `before` is null for one it
 * inserted, `after` null for one it deleted.
 */
export type PassageVersionChange = {
  uuid: string;
  before: number | null;
  after: number | null;
};

export type SavePassagesWithDeletionsResult = {
  success: boolean;
  savedCount: number;
  deletedCount?: number;
  passages: SavedPassageRow[];
  renumberedPassages: RenumberedPassageRow[];
  error?: string;
  /** Problems that did not stop the save; it still succeeded. */
  warnings?: string[];
  /** The save failed, but may have been applied: its response was lost. */
  outcomeUnknown?: boolean;
  /**
   * The save was refused because these passages changed since the versions
   * it expected.
   */
  conflict?: { passageUuids: string[] };
  /** The versions of the passages the save touched. */
  versions?: PassageVersionChange[];
  /**
   * For a save that deletes passages, what pointed at them, read before the
   * delete: the endnote links it deleted, the alignments detached from the
   * passages, and what it left pointing at nothing.
   */
  references?: PassageReferences;
};

/** A passage row with every column, so a batch upsert nulls nothing. */
export type PassageWriteRow = Omit<
  PassageRowDTO,
  'xmlId' | 'parent' | 'toh'
> & {
  xmlId: string | null;
  parent: string | null;
  toh: TohokuCatalogEntry | null;
};

/** An annotation row with every column, so a batch upsert nulls nothing. */
export type AnnotationWriteRow = {
  uuid: string;
  passage_uuid: string;
  type: AnnotationDTOType;
  start: number;
  end: number;
  content: AnnotationDTOContent[];
  toh: string | null;
};

/**
 * Where a new passage goes, by a saved passage next to it: the one it
 * follows, or, when it is first in its section, the one it precedes. Null
 * when neither exists; the passage's own sort then places it.
 */
export type NewPassageAnchor = PassageAnchor | null;

/** A saved passage to place another one directly after or before. */
export type PassageAnchor = { after: string } | { before: string };

/** A step that failed, and why. */
export type StepError = { error: string };

export const failure = (
  error: string,
  savedCount = 0,
): SavePassagesWithDeletionsResult => ({
  success: false,
  savedCount,
  passages: [],
  renumberedPassages: [],
  error,
});
