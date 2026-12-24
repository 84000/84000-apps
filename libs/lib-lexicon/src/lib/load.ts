import type { SupabaseClient } from '@supabase/supabase-js';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { batches } from './batches';
import type { Dictionary } from './manifest';
import type { DictionaryRows } from './rows';

/** What an import did to a source. */
export type LoadOutcome = 'added' | 'replaced' | 'source updated' | 'unchanged';

// The API stops any statement after 8 seconds, so each request is kept small.
const INSERT_LIMITS = { rows: 2_000, bytes: 1_000_000 };
/** Entries per delete. Their keys and equivalents go with them. */
const DELETE_ROWS = 2_000;

type RowTable = 'entries' | 'lookup_keys' | 'equivalents';
type StoredSource = { uuid: string; slug: string; permission: string } & Record<
  string,
  unknown
>;
type ApiError = { message: string; details?: string | null } | null;

const throwIf = (error: ApiError) => {
  if (!error) return;
  // A network failure says only "fetch failed" and keeps the reason in here.
  const cause = /^Caused by: (.+)$/m.exec(error.details ?? '')?.[1];
  throw new Error(cause ? `${error.message} (${cause})` : error.message);
};

const succeed = async <T>(
  request: PromiseLike<{ data: T | null; error: ApiError }>,
) => {
  const { data, error } = await request;
  throwIf(error);
  return data;
};

const lexicon = (client: SupabaseClient) => client.schema('lexicon');

/** The host that `client` sends its requests to. */
export const projectHost = (client: SupabaseClient): string =>
  new URL(lexicon(client).url).host;

/** Changes whenever any row does, so a source's rows needn't be read back. */
const fingerprint = ({ entries, keys, equivalents }: DictionaryRows) => {
  const hash = createHash('sha256');
  for (const table of [entries, keys, equivalents]) {
    hash.update(`${table.length}\n`);
    for (const row of table) hash.update(JSON.stringify(row));
  }
  return hash.digest('hex');
};

const sourceDetails = (dictionary: Dictionary, rows: DictionaryRows) => ({
  title: dictionary.title,
  citation: dictionary.citation,
  license_note: dictionary.license,
  permission: dictionary.permission,
  headword_language: dictionary.languages.headword,
  definition_languages: dictionary.languages.definition,
  machine_generated: dictionary.machine_generated,
  file_checksums: { ...rows.checksums, rows: fingerprint(rows) },
});

const findSource = async (
  client: SupabaseClient,
  slug: string,
): Promise<StoredSource | undefined> => {
  const found = await succeed<StoredSource[]>(
    lexicon(client).from('sources').select('*').eq('slug', slug),
  );
  return found?.[0];
};

/** Removes a source a batch of entries at a time, so no request runs long. */
const removeSource = async (client: SupabaseClient, slug: string) => {
  const source = await findSource(client, slug);
  if (!source) return;
  for (;;) {
    const last = await succeed<{ position: number }[]>(
      lexicon(client)
        .from('entries')
        .select('position')
        .eq('source_uuid', source.uuid)
        .order('position', { ascending: false })
        .limit(1),
    );
    if (!last?.length) break;
    await succeed(
      lexicon(client)
        .from('entries')
        .delete()
        .eq('source_uuid', source.uuid)
        .gt('position', last[0].position - DELETE_ROWS),
    );
  }
  await succeed(
    lexicon(client).from('sources').delete().eq('uuid', source.uuid),
  );
};

const insertRows = async (
  client: SupabaseClient,
  source_uuid: string,
  { entries, keys, equivalents }: DictionaryRows,
) => {
  const insert = async (table: RowTable, rows: Record<string, unknown>[]) => {
    for (const batch of batches(rows, INSERT_LIMITS)) {
      await succeed(lexicon(client).from(table).insert(batch));
    }
  };
  await insert(
    'entries',
    entries.map((r) => ({
      source_uuid,
      position: r.position,
      headword: r.headword,
      headword_normalized: r.headwordNormalized,
      definition: r.definition,
      definition_text: r.definitionText,
    })),
  );
  await insert(
    'lookup_keys',
    keys.map((r) => ({
      source_uuid,
      entry_position: r.entryPosition,
      position: r.position,
      key: r.key,
      key_normalized: r.keyNormalized,
    })),
  );
  await insert(
    'equivalents',
    equivalents.map((r) => ({
      source_uuid,
      entry_position: r.entryPosition,
      position: r.position,
      language: r.language,
      term: r.term,
      term_normalized: r.termNormalized,
    })),
  );
};

const holdsAllRows = async (
  client: SupabaseClient,
  source: string,
  { entries, keys, equivalents }: DictionaryRows,
): Promise<boolean> => {
  const holds = async (table: RowTable, expected: number) => {
    // Not a HEAD request, which would lose the message of an error.
    const { count, error } = await lexicon(client)
      .from(table)
      .select('position', { count: 'exact' })
      .eq('source_uuid', source)
      .limit(1);
    throwIf(error);
    return count === expected;
  };
  return (
    (await holds('entries', entries.length)) &&
    (await holds('lookup_keys', keys.length)) &&
    (await holds('equivalents', equivalents.length))
  );
};

/**
 * Makes `lexicon` hold exactly these rows for one source. A new version is
 * loaded under a temporary slug that only `editor.admin` can read, and takes
 * the dictionary's slug in a single request once it is complete. A reader finds
 * the old version or the new one, and a failed run leaves the old one in place.
 *
 * Two imports of the same dictionary must not run at once. Each clears the
 * other's temporary source, which can leave the dictionary empty until the next
 * run.
 */
export const loadDictionary = async (
  client: SupabaseClient,
  dictionary: Dictionary,
  rows: DictionaryRows,
): Promise<LoadOutcome> => {
  const { slug } = dictionary;
  // A manifest slug can't hold two hyphens in a row, so these are never taken.
  const loadingSlug = `${slug}--loading`;
  const oldSlug = `${slug}--old`;
  await removeSource(client, loadingSlug);
  await removeSource(client, oldSlug);

  const details = sourceDetails(dictionary, rows);
  const current = await findSource(client, slug);
  const stored = current?.['file_checksums'] as { rows?: string } | undefined;
  if (
    current &&
    stored?.rows === details.file_checksums.rows &&
    (await holdsAllRows(client, current.uuid, rows))
  ) {
    if (isDeepStrictEqual({ ...current, ...details }, current)) {
      return 'unchanged';
    }
    await succeed(
      lexicon(client).from('sources').update(details).eq('uuid', current.uuid),
    );
    return 'source updated';
  }

  const added = await succeed<StoredSource[]>(
    lexicon(client)
      .from('sources')
      .insert({ ...details, slug: loadingSlug, permission: 'editor.admin' })
      .select('*'),
  );
  if (!added?.length) throw new Error('the new source was not stored');
  const [next] = added;
  await insertRows(client, next.uuid, rows);
  if (!(await holdsAllRows(client, next.uuid, rows))) {
    throw new Error('the stored row counts differ from the files');
  }

  // One request, so one transaction. The old version comes first, because it
  // has to give up the slug before the new one can take it.
  const live = { ...next, slug, permission: details.permission };
  const retired = current && {
    ...current,
    slug: oldSlug,
    permission: 'editor.admin',
  };
  await succeed(
    lexicon(client)
      .from('sources')
      .upsert(retired ? [retired, live] : [live], { onConflict: 'uuid' }),
  );
  await removeSource(client, oldSlug);
  return current ? 'replaced' : 'added';
};
