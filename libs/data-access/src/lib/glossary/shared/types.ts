/**
 * Shared edits: in-place changes to rows that several works use, authorities
 * and names, guarded by who uses them.
 */

/** An authority's fields a shared edit changes. */
export type SharedAuthorityFields = {
  headword: string;
  headwordLanguage: string | null;
  definition: string | null;
};

/** A name's fields a shared edit changes. */
export type SharedNameFields = {
  language: string | null;
  content: string;
  contentTransformed: string | null;
};

/** A glossary entry (its root) using a shared row. */
export type SharedEntryUser = { uuid: string; name: string | null };

/** A `creators` row using a shared row. */
export type SharedCreatorUser = { uuid: string; type: string };

/** Who uses a shared row: entries and creators, grouped by work. */
export type SharedAffected = {
  entryCount: number;
  creatorCount: number;
  works: {
    workUuid: string;
    toh: string | null;
    title: string | null;
    entries: SharedEntryUser[];
    creators: SharedCreatorUser[];
  }[];
};

/** An `affected` list as its uuids alone, which is all a real call compares. */
export type SharedAffectedUuids = { entries: string[]; creators?: string[] };

/**
 * One op. `expect` holds stored values as last read; `affected` is the op's
 * list from a dry run, sent back as is or as its uuids. A real call needs
 * both: `expect` with every field of `set`.
 */
export type SharedEditOp =
  | {
      op: 'update-authority';
      uuid: string;
      set: Partial<SharedAuthorityFields>;
      expect?: Partial<SharedAuthorityFields>;
      affected?: SharedAffected | SharedAffectedUuids;
    }
  | {
      op: 'update-name';
      uuid: string;
      set: Partial<SharedNameFields>;
      expect?: Partial<SharedNameFields>;
      affected?: SharedAffected | SharedAffectedUuids;
    };

/** What an op changes, and who it reaches. */
export type SharedEditReport =
  | {
      op: 'update-authority';
      uuid: string;
      before: SharedAuthorityFields;
      after: SharedAuthorityFields;
      affected: SharedAffected;
    }
  | {
      op: 'update-name';
      uuid: string;
      before: SharedNameFields;
      after: SharedNameFields;
      affected: SharedAffected;
    };

export type SharedEditFailure =
  | 'invalid'
  | 'not-found'
  | 'stale'
  | 'forbidden'
  | 'failed';

export type SharedEditResult =
  | {
      success: true;
      dryRun: boolean;
      /** Where the change shows: other works' drafts now, their publications later. */
      notice: string;
      ops: SharedEditReport[];
    }
  | {
      success: false;
      reason: SharedEditFailure;
      error: string;
      /** The input field at fault, when there is one. */
      field?: string;
      /** The write may have been applied: re-read before anything else. */
      outcomeUnknown: boolean;
    };

/** Where a shared edit shows, said in every result. */
export const SHARED_EDIT_NOTICE =
  'Other works that use these rows show the change in their drafts now; their published glossaries show it only when each work is next republished.';
