import type { DataClient } from '../types';
import { inBatches } from '../passage/in-batches';

/** PostgREST returns at most this many rows per request, without an error. */
export const PAGE_SIZE = 1000;

/** A work as the link lists show it. */
export type LinkWorkRef = {
  uuid: string;
  toh: string | null;
  title: string | null;
};

/** A work and whether it has a published version. */
export type LinkWork = LinkWorkRef & { published: boolean };

type WorkRow = {
  uuid: string;
  toh: string | null;
  title: string | null;
  published_version_uuid: string | null;
};

/** A passage's place: its work, label and reading order. */
export type LinkPassage = {
  uuid: string;
  workUuid: string;
  label: string | null;
  sort: number | null;
  content: string;
};

type PassageRow = {
  uuid: string;
  work_uuid: string;
  label: string | null;
  sort: number | null;
  content: string | null;
};

/**
 * Every row of `table` whose `column` is one of `values`, read in `in`
 * batches and paged by `orderBy`. Null when a read fails.
 */
export const readRowsIn = async <T>({
  client,
  table,
  columns,
  column,
  values,
  orderBy,
}: {
  client: DataClient;
  table: string;
  columns: string;
  column: string;
  values: readonly string[];
  /** A unique column, so pages neither skip nor repeat rows. */
  orderBy: string;
}): Promise<T[] | null> => {
  const rows: T[] = [];
  for (const batch of inBatches([...new Set(values)])) {
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const { data, error } = await client
        .from(table)
        .select(columns)
        .in(column, batch)
        .order(orderBy, { ascending: true })
        .range(offset, offset + PAGE_SIZE - 1);

      if (error) {
        console.error(`Error reading ${table}:`, error);
        return null;
      }

      const page = (data ?? []) as T[];
      rows.push(...page);
      if (page.length < PAGE_SIZE) break;
    }
  }
  return rows;
};

/** Which of `uuids` are a row's `column` in `table`. Null when a read fails. */
export const existingUuids = async (
  client: DataClient,
  table: string,
  column: string,
  uuids: readonly string[],
): Promise<Set<string> | null> => {
  const rows = await readRowsIn<Record<string, string>>({
    client,
    table,
    columns: column,
    column,
    values: uuids,
    // Unique in every table probed except the folios, where a folio shared by
    // two works is two rows; ordering by `uuid` keeps those pages stable.
    orderBy: 'uuid',
  });
  return rows ? new Set(rows.map((row) => row[column])) : null;
};

/** The works named by `uuids`, keyed by uuid. Null when a read fails. */
export const readLinkWorks = async (
  client: DataClient,
  uuids: readonly string[],
): Promise<Map<string, LinkWork> | null> => {
  const rows = await readRowsIn<WorkRow>({
    client,
    table: 'works',
    columns: 'uuid, toh, title, published_version_uuid',
    column: 'uuid',
    values: uuids,
    orderBy: 'uuid',
  });
  if (!rows) return null;
  return new Map(
    rows.map((row) => [
      row.uuid,
      {
        uuid: row.uuid,
        toh: row.toh ?? null,
        title: row.title ?? null,
        published: Boolean(row.published_version_uuid),
      },
    ]),
  );
};

/** The passages named by `uuids`, keyed by uuid. Null when a read fails. */
export const readLinkPassages = async (
  client: DataClient,
  uuids: readonly string[],
): Promise<Map<string, LinkPassage> | null> => {
  const rows = await readRowsIn<PassageRow>({
    client,
    table: 'passages',
    columns: 'uuid, work_uuid, label, sort, content',
    column: 'uuid',
    values: uuids,
    orderBy: 'uuid',
  });
  if (!rows) return null;
  return new Map(
    rows.map((row) => [
      row.uuid,
      {
        uuid: row.uuid,
        workUuid: row.work_uuid,
        label: row.label ?? null,
        sort: row.sort ?? null,
        content: row.content ?? '',
      },
    ]),
  );
};

/** A work without its published flag. */
export const workRef = (work?: LinkWork): LinkWorkRef | null =>
  work ? { uuid: work.uuid, toh: work.toh, title: work.title } : null;
