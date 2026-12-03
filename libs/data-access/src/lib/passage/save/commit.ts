import type { DataClient } from '../../types';
import type {
  AnnotationWriteRow,
  ExpectedVersions,
  PassageVersionChange,
  PassageWriteRow,
  RenumberedPassageRow,
} from './types';

/** Passages per call when a save is committed in chunks. */
export const CHUNK_PASSAGES = 500;
/** Annotations per call when a save is committed in chunks. */
export const CHUNK_ANNOTATIONS = 10_000;

/** Every row a save writes, as `apply_passage_save` takes them. */
export type SaveCommit = {
  passages: PassageWriteRow[];
  labels: RenumberedPassageRow[];
  annotations: AnnotationWriteRow[];
  deleteAnnotations: string[];
  deletePassages: string[];
  /** Versions to check before writing; none means no check. */
  expected?: ExpectedVersions;
};

export type CommitFailure = {
  error: string;
  /** Passages committed by earlier chunks. */
  savedPassages: number;
  /** The call may have been applied: its response was lost. */
  outcomeUnknown: boolean;
  /** Passages whose version had changed: the call was refused. */
  conflict?: string[];
};

/** What a caller that planned from a read should do after a conflict. */
export const REPLAN_AFTER_CONFLICT =
  'Another edit landed after this call read them: re-read those passages and plan the edits again.';

/** The passages a refused call named as changed, or undefined for another error. */
export const conflictOf = (error: {
  code?: string;
  details?: string | null;
  hint?: string | null;
}): string[] | undefined => {
  if (error.code !== 'PT409' || error.hint !== 'version') return undefined;
  try {
    const uuids: unknown = JSON.parse(error.details ?? '[]');
    return Array.isArray(uuids) ? uuids.map(String) : [];
  } catch {
    return [];
  }
};

/**
 * The expected versions each chunk checks: every one not yet written by an
 * earlier chunk, so a passage that changed before the first call refuses the
 * whole save.
 */
const expectedPerChunk = (
  chunks: SaveCommit[],
  expected: ExpectedVersions = {},
): ExpectedVersions[] => {
  const written = new Set<string>();
  return chunks.map((chunk) => {
    const remaining = Object.fromEntries(
      Object.entries(expected).filter(([uuid]) => !written.has(uuid)),
    );
    chunk.passages.forEach((row) => written.add(row.uuid));
    chunk.annotations.forEach((row) => written.add(row.passage_uuid));
    return remaining;
  });
};

/** Each passage's version before the first call and after the last. */
const mergeVersions = (
  calls: PassageVersionChange[][],
): PassageVersionChange[] => {
  const merged = new Map<string, PassageVersionChange>();
  calls.flat().forEach((change) => {
    const earlier = merged.get(change.uuid);
    merged.set(
      change.uuid,
      earlier ? { ...change, before: earlier.before } : change,
    );
  });
  return [...merged.values()];
};

/**
 * A large save that only writes rows, such as an import, split into calls
 * small enough to finish within the statement timeout. Each passage's
 * annotations go with it, and a passage with more annotations than a call
 * holds goes alone. A save that deletes or renumbers is never split: a
 * failure partway would leave those half done, so it commits in one call.
 */
export const chunkCommit = (commit: SaveCommit): SaveCommit[] => {
  if (
    commit.deletePassages.length > 0 ||
    commit.deleteAnnotations.length > 0 ||
    commit.labels.length > 0 ||
    (commit.passages.length <= CHUNK_PASSAGES &&
      commit.annotations.length <= CHUNK_ANNOTATIONS)
  ) {
    return [commit];
  }
  // By passage, the rewritten ones first, then those only their annotations
  // change on.
  const groups = new Map<
    string,
    { passage?: PassageWriteRow; annotations: AnnotationWriteRow[] }
  >(
    commit.passages.map((row) => [row.uuid, { passage: row, annotations: [] }]),
  );
  commit.annotations.forEach((row) => {
    const group = groups.get(row.passage_uuid);
    if (group) group.annotations.push(row);
    else groups.set(row.passage_uuid, { annotations: [row] });
  });

  const chunks: SaveCommit[] = [];
  let chunk: SaveCommit | undefined;
  groups.forEach(({ passage, annotations }) => {
    if (
      !chunk ||
      chunk.passages.length >= CHUNK_PASSAGES ||
      (chunk.annotations.length > 0 &&
        chunk.annotations.length + annotations.length > CHUNK_ANNOTATIONS)
    ) {
      chunk = {
        passages: [],
        labels: [],
        annotations: [],
        deleteAnnotations: [],
        deletePassages: [],
      };
      chunks.push(chunk);
    }
    if (passage) chunk.passages.push(passage);
    chunk.annotations.push(...annotations);
  });
  return chunks;
};

/**
 * Codes that can arrive after the server received `COMMIT`, when the
 * transaction may have committed: a connection exception (class 08), a server
 * shutdown or restart (57P01, 57P02, 57P03), and PostgREST losing its
 * database connection (PGRST001).
 */
const COMMIT_MAY_HAVE_LANDED = /^(?:08[0-9A-Z]{3}|57P0[123]|PGRST001)$/;

/**
 * Whether a failed call is known to have written nothing: Postgres rolled it
 * back (a SQLSTATE), or PostgREST refused it before running it. A code that
 * can arrive once `COMMIT` was sent (see `COMMIT_MAY_HAVE_LANDED`) is not
 * known to.
 */
export const rolledBack = (code: unknown) =>
  typeof code === 'string' &&
  /^(?:[0-9A-Z]{5}|PGRST\d+)$/.test(code) &&
  !COMMIT_MAY_HAVE_LANDED.test(code);

/**
 * Writes a planned save through `apply_passage_save`, which applies each call
 * in one transaction. With `chunked`, a large save that only writes rows is
 * written in chunks (see `chunkCommit`), so is not all-or-nothing: on a
 * failure, the chunks before it stay written.
 *
 * A call that errors or throws without Postgres's answer may have been
 * applied, and is reported with `outcomeUnknown`. A call refused because a
 * passage changed since its expected version is reported with `conflict`.
 */
export const commitSave = async (
  client: DataClient,
  commit: SaveCommit,
  { chunked = false }: { chunked?: boolean } = {},
): Promise<
  { savedPassages: number; versions: PassageVersionChange[] } | CommitFailure
> => {
  let savedPassages = 0;
  const chunks = chunked ? chunkCommit(commit) : [commit];
  const expected = expectedPerChunk(chunks, commit.expected);
  const versions: PassageVersionChange[][] = [];
  for (const [at, chunk] of chunks.entries()) {
    let error: {
      message: string;
      code?: string;
      details?: string | null;
      hint?: string | null;
    } | null;
    let data: { versions?: PassageVersionChange[] } | null = null;
    const checks = Object.entries(expected[at]);
    try {
      ({ data, error } = await client.rpc('apply_passage_save', {
        p_passages: chunk.passages,
        p_labels: chunk.labels,
        p_annotations: chunk.annotations,
        p_delete_annotations: chunk.deleteAnnotations,
        p_delete_passages: chunk.deletePassages,
        // Sent only with versions, so a save without them makes the same call
        // as before.
        ...(checks.length
          ? {
              p_expected: checks.map(([uuid, version]) => ({ uuid, version })),
            }
          : {}),
      }));
    } catch (thrown) {
      // Sent, but with no answer to say whether it committed.
      error = {
        message: thrown instanceof Error ? thrown.message : String(thrown),
      };
    }
    if (error) {
      console.error('Error committing passage save:', error);
      const conflict = conflictOf(error);
      if (conflict) {
        const changed = `passages changed since they were read: ${conflict.join(', ')}`;
        return {
          error: savedPassages
            ? `Partly saved: the first ${savedPassages} of ${commit.passages.length} passages were saved, and the rest were not, because ${changed}`
            : `Nothing was saved: ${changed}`,
          savedPassages,
          outcomeUnknown: false,
          conflict,
        };
      }
      const unknown = !rolledBack(error.code);
      const before = `the first ${savedPassages} of ${commit.passages.length} passages were saved`;
      const why = savedPassages
        ? unknown
          ? `Partly saved: ${before}, and the rest may have been`
          : `Partly saved: ${before}, and the rest were not`
        : unknown
          ? 'The save may have been applied'
          : 'Nothing was saved';
      return {
        error: `${why}: ${error.message}`,
        savedPassages,
        outcomeUnknown: unknown,
      };
    }
    savedPassages += chunk.passages.length;
    versions.push(data?.versions ?? []);
  }
  return { savedPassages, versions: mergeVersions(versions) };
};
