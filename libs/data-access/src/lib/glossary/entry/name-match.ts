import { readKeyset } from '../../read/paging';
import type { DataClient } from '../../types';
import type { NameRow } from './plan-types';
import { pick } from './plan-util';

/**
 * Matching a name's text to the `names` row it should reuse. A name whose
 * authority, language and content are already a row links that row instead
 * of adding another. This reads, for each text, the row to reuse; the
 * planner links it with `reuseName` (see `plan-names.ts`), and the panel
 * offers the same rows to pick from.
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

type MatchRow = NameRow & { created_at: string | null };

const COLUMNS =
  'uuid,authority_uuid,language,content,content_transformed,internal,created_at';

/** Oldest first, a row without a creation time last; then by uuid. */
const byAge = (a: MatchRow, b: MatchRow) => {
  if (a.created_at !== b.created_at) {
    if (a.created_at === null) return 1;
    if (b.created_at === null) return -1;
    return a.created_at < b.created_at ? -1 : 1;
  }
  return a.uuid < b.uuid ? -1 : a.uuid > b.uuid ? 1 : 0;
};

/**
 * Of rows sharing a key, the one a name reuses: the oldest, never an
 * `internal = true` row (`internal` null and false are alike).
 */
export const pickReusable = (
  rows: readonly MatchRow[],
): NameRow | undefined => {
  const [oldest] = rows.filter((row) => row.internal !== true).sort(byAge);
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
 * Every names row of one authority in one language. Matched in JS rather
 * than with a `content` filter: PostgREST lists don't escape quotes.
 */
const readRows = (
  client: DataClient,
  authorityUuid: string,
  language: string,
): Promise<MatchRow[]> =>
  readKeyset<MatchRow>({
    build: () =>
      client
        .from('names')
        .select(COLUMNS)
        .eq('authority_uuid', authorityUuid)
        .eq('language', language),
    idColumn: 'uuid',
    what: 'names',
  });

/** For each text among `rows`, the row a name with it reuses, by `nameKey`. */
const reusableByKey = (rows: readonly MatchRow[]): Map<string, NameRow> => {
  const byKey = new Map<string, MatchRow[]>();
  for (const row of rows) {
    const k = nameKey({
      authorityUuid: row.authority_uuid,
      language: row.language,
      content: row.content,
    });
    byKey.set(k, [...(byKey.get(k) ?? []), row]);
  }
  const reusable = new Map<string, NameRow>();
  for (const [k, group] of byKey) {
    const row = pickReusable(group);
    if (row) reusable.set(k, row);
  }
  return reusable;
};

/**
 * For each key, the names row a name with that text reuses, by `nameKey`;
 * keys with none are absent. Throws when it can't read.
 */
export const readReusableNames = async (
  client: DataClient,
  keys: readonly NameKey[],
): Promise<Map<string, NameRow>> => {
  const wanted = new Set(keys.map(nameKey));
  const groups = new Map<string, NameKey>();
  for (const key of keys) {
    groups.set(JSON.stringify([key.authorityUuid, key.language]), key);
  }
  const rows = await Promise.all(
    [...groups.values()].map((key) =>
      readRows(client, key.authorityUuid, key.language),
    ),
  );
  const reusable = reusableByKey(rows.flat());
  for (const k of reusable.keys()) if (!wanted.has(k)) reusable.delete(k);
  return reusable;
};

/** A names row a new name may reuse. */
export type ReusableName = {
  uuid: string;
  language: string;
  /** The Wylie, for a Tibetan name. */
  content: string;
  /** The Tibetan script, for a Tibetan name. */
  contentTransformed: string | null;
};

const collator = new Intl.Collator('en-US');

/**
 * The names an entry of `authorityUuid` may reuse in `language`: one row per
 * text, the one a save would link, by text. Null when the read fails.
 */
export const getReusableNames = async ({
  client,
  authorityUuid,
  language,
}: {
  client: DataClient;
  authorityUuid: string;
  language: string;
}): Promise<ReusableName[] | null> => {
  try {
    const rows = await readRows(client, authorityUuid, language);
    return [...reusableByKey(rows).values()]
      .map((row) => ({
        uuid: row.uuid,
        language,
        content: row.content,
        contentTransformed: row.content_transformed,
      }))
      .sort((a, b) => collator.compare(a.content, b.content));
  } catch (error) {
    console.error(
      `Error reading names of authority ${authorityUuid} in ${language}:`,
      error,
    );
    return null;
  }
};
