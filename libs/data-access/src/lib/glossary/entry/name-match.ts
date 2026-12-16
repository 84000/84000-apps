import { inBatches } from '../../passage/in-batches';
import type { DataClient } from '../../types';
import type { NameRow } from './plan-types';
import { pick } from './plan-util';

/**
 * Matching a name's text to the `names` row it should reuse. A name whose
 * authority, language and content are already a row links that row instead
 * of adding another. This reads, for each text, the row to reuse; the
 * planner links it with `reuseName` (see `plan-names.ts`).
 */

/** What a names row is matched on. Tibetan matches on its Wylie `content`. */
export type NameKey = {
  authorityUuid: string;
  language: string;
  content: string;
};

/** A key's string form, for maps. */
export const nameKey = ({
  authorityUuid,
  language,
  content,
}: {
  authorityUuid: string;
  language: string | null;
  content: string;
}) => JSON.stringify([authorityUuid, language, content]);

type MatchRow = NameRow & { created_at: string };

const COLUMNS =
  'uuid,authority_uuid,language,content,content_transformed,internal,created_at';
/** Rows one request returns at most (PostgREST's `max_rows`). */
const PAGE = 1000;

/**
 * Of rows sharing a key, the one a name reuses: the oldest, never an
 * `internal = true` row (`internal` null and false are alike).
 */
export const pickReusable = (
  rows: readonly MatchRow[],
): NameRow | undefined => {
  const [oldest] = rows
    .filter((row) => row.internal !== true)
    .sort((a, b) =>
      a.created_at === b.created_at
        ? a.uuid < b.uuid
          ? -1
          : 1
        : a.created_at < b.created_at
          ? -1
          : 1,
    );
  return (
    oldest &&
    pick(oldest, [
      'uuid',
      'authority_uuid',
      'language',
      'content',
      'content_transformed',
      'internal',
    ])
  );
};

/**
 * For each key, the names row a name with that text reuses, by `nameKey`;
 * keys with none are absent. Throws when it can't read.
 */
export const readReusableNames = async (
  client: DataClient,
  keys: readonly NameKey[],
): Promise<Map<string, NameRow>> => {
  // One query per authority and language, over its contents.
  const groups = new Map<string, { key: NameKey; contents: Set<string> }>();
  for (const key of keys) {
    const group = JSON.stringify([key.authorityUuid, key.language]);
    const found = groups.get(group);
    if (found) found.contents.add(key.content);
    else groups.set(group, { key, contents: new Set([key.content]) });
  }

  const byKey = new Map<string, MatchRow[]>();
  for (const { key, contents } of groups.values()) {
    for (const batch of inBatches([...contents])) {
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await client
          .from('names')
          .select(COLUMNS)
          .eq('authority_uuid', key.authorityUuid)
          .eq('language', key.language)
          .in('content', batch)
          .order('uuid')
          .range(from, from + PAGE - 1);
        if (error) throw new Error(`reading names: ${error.message}`);
        const rows = (data ?? []) as MatchRow[];
        for (const row of rows) {
          const k = nameKey({
            authorityUuid: row.authority_uuid,
            language: row.language,
            content: row.content,
          });
          byKey.set(k, [...(byKey.get(k) ?? []), row]);
        }
        if (rows.length < PAGE) break;
      }
    }
  }

  const reusable = new Map<string, NameRow>();
  for (const [k, rows] of byKey) {
    const row = pickReusable(rows);
    if (row) reusable.set(k, row);
  }
  return reusable;
};
