import type { AnnotationDTO, DataClient } from '../../types';
import { readAnnotationsByPassageUuids } from '../batch';
import { inBatches } from '../in-batches';
import type { ExistingAnnotationRow, ExistingPassageRow } from './diff';
import type { ExpectedVersions, StepError } from './types';

/** A stored passage about to be deleted: what renumbering needs of it. */
export type DeletedPassageRow = {
  uuid: string;
  sort: number;
  label: string;
  work_uuid: string;
};

/**
 * The stored rows of the given passages. A batch of uuids returns at most
 * that many rows, so no batch reaches PostgREST's 1000-row cap.
 */
export const readExistingPassages = async (
  client: DataClient,
  uuids: readonly string[],
): Promise<{ data: ExistingPassageRow[] } | StepError> => {
  const rows: ExistingPassageRow[] = [];
  for (const batch of inBatches(uuids)) {
    const { data, error } = await client
      .from('passages')
      .select('uuid, content, label, sort, type, work_uuid, xmlId, parent, toh')
      .in('uuid', batch);
    if (error) {
      console.error('Error reading stored passages:', error);
      return { error: `Failed to read stored passages: ${error.message}` };
    }
    rows.push(...((data ?? []) as ExistingPassageRow[]));
  }
  return { data: rows };
};

/**
 * The version of each of `uuids` as stored now, or null for one that is not
 * stored (or that the caller may not read).
 */
export const readPassageVersions = async (
  client: DataClient,
  uuids: readonly string[],
): Promise<{ data: ExpectedVersions } | StepError> => {
  const versions: ExpectedVersions = Object.fromEntries(
    uuids.map((uuid) => [uuid, null]),
  );
  for (const batch of inBatches(uuids)) {
    const { data, error } = await client
      .from('passages')
      .select('uuid, version')
      .in('uuid', batch);
    if (error) {
      console.error('Error reading passage versions:', error);
      return { error: `Failed to read passage versions: ${error.message}` };
    }
    for (const row of (data ?? []) as { uuid: string; version: number }[]) {
      versions[row.uuid] = row.version;
    }
  }
  return { data: versions };
};

/**
 * The passages among `expected` whose stored version differs from it: changed,
 * deleted, or, expected not to exist, stored.
 */
export const readStaleVersions = async (
  client: DataClient,
  expected: ExpectedVersions,
): Promise<{ data: string[] } | StepError> => {
  const stored = await readPassageVersions(client, Object.keys(expected));
  if ('error' in stored) return stored;
  return {
    data: Object.entries(expected)
      .filter(([uuid, version]) => stored.data[uuid] !== version)
      .map(([uuid]) => uuid),
  };
};

/** The stored rows of the passages a save deletes; missing ones are skipped. */
export const readDeletedPassages = async (
  client: DataClient,
  uuids: readonly string[],
): Promise<{ data: DeletedPassageRow[] } | StepError> => {
  const rows: DeletedPassageRow[] = [];
  for (const batch of inBatches(uuids)) {
    const { data, error } = await client
      .from('passages')
      .select('uuid, sort, label, work_uuid')
      .in('uuid', batch);
    if (error) {
      console.error('Error reading passages marked for deletion:', error);
      return {
        error: `Failed to read passages marked for deletion: ${error.message}`,
      };
    }
    rows.push(...((data ?? []) as DeletedPassageRow[]));
  }
  return { data: rows };
};

/**
 * Every stored annotation on the given passages, of every type, legacy and
 * draft-only rows included: the rows the save writes over. Batched and paged
 * by `readAnnotationsByPassageUuids`.
 */
export const readExistingAnnotations = async (
  client: DataClient,
  passageUuids: readonly string[],
): Promise<{ data: ExistingAnnotationRow[] } | StepError> => {
  const read = await readAnnotationsByPassageUuids({
    client,
    passageUuids,
    source: 'draft',
    includeDeprecated: true,
  });
  if ('error' in read) {
    console.error('Error reading stored annotations:', read.error);
    return { error: `Failed to read stored annotations: ${read.error}` };
  }
  return {
    data: [...read.data.values()].flat().map((row: AnnotationDTO) => ({
      ...row,
      passage_uuid: row.passage_uuid ?? '',
    })),
  };
};
