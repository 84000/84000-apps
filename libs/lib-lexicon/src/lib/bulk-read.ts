import type { SupabaseClient } from '@supabase/supabase-js';
import { lexicon, succeed } from './api';
import { batches } from './batches';
import { isLiveSlug } from './load';
import type { LexiconLanguage } from './query-forms';
import type { DictionaryForm } from './term-index';

/** A dictionary with everything that says what it is and who may read it. */
export type LexiconSource = {
  /** New whenever an import changes the entries. */
  uuid: string;
  slug: string;
  title: string;
  citation: string | null;
  licenseNote: string;
  permission: string;
  headwordLanguage: LexiconLanguage;
};

/** An entry as a whole file of them needs it: nothing cut, nothing normalized. */
export type WholeEntry = {
  position: number;
  headword: string;
  definition: string;
  equivalents: { language: LexiconLanguage; term: string }[];
};

/** The most rows the API returns to one request. */
const PAGE_ROWS = 1_000;
const REQUESTS_AT_ONCE = 8;
/** Entries per request for definitions, whose positions go in the URL. */
const ENTRIES_PER_REQUEST = 400;

const inParallel = async <T, R>(
  items: T[],
  run: (item: T) => Promise<R[]>,
): Promise<R[]> => {
  const results: R[] = [];
  for (const batch of batches(items, {
    rows: REQUESTS_AT_ONCE,
    bytes: Infinity,
  })) {
    for (const rows of await Promise.all(batch.map(run))) {
      for (const row of rows) results.push(row);
    }
  }
  return results;
};

/**
 * Every dictionary this client can read, by slug, without the import's
 * temporary copies. A service_role client reads them all, so its caller must
 * check each `permission`.
 */
export const readLexiconSources = async (
  client: SupabaseClient,
): Promise<LexiconSource[]> => {
  const rows = await succeed(
    lexicon(client)
      .from('sources')
      .select(
        'uuid, slug, title, citation, license_note, permission, headword_language',
      )
      .order('slug'),
  );
  return (rows ?? [])
    .filter((row) => isLiveSlug(row.slug))
    .map(({ license_note, headword_language, ...row }) => ({
      ...row,
      licenseNote: license_note,
      headwordLanguage: headword_language,
    }));
};

const readHeadwords = async (
  client: SupabaseClient,
  sourceUuid: string,
): Promise<DictionaryForm[]> => {
  const entries = () =>
    lexicon(client)
      .from('entries')
      .select('position, headword_normalized')
      .eq('source_uuid', sourceUuid);
  const last = await succeed(
    entries().order('position', { ascending: false }).limit(1),
  );
  const count = last?.length ? last[0].position + 1 : 0;
  const starts = Array.from(
    { length: Math.ceil(count / PAGE_ROWS) },
    (_, page) => page * PAGE_ROWS,
  );
  // By position, not by offset, so that no request reads past rows to skip them.
  return inParallel(starts, async (start) => {
    const rows = await succeed(
      entries()
        .gte('position', start)
        .lt('position', start + PAGE_ROWS),
    );
    return (rows ?? []).map((row) => ({
      position: row.position,
      form: row.headword_normalized,
    }));
  });
};

const readLookupKeys = async (
  client: SupabaseClient,
  sourceUuid: string,
): Promise<DictionaryForm[]> => {
  const keys: DictionaryForm[] = [];
  for (;;) {
    const rows = await succeed(
      lexicon(client)
        .from('lookup_keys')
        .select('entry_position, key, key_normalized')
        .eq('source_uuid', sourceUuid)
        .order('entry_position')
        .order('position')
        .range(keys.length, keys.length + PAGE_ROWS - 1),
    );
    for (const row of rows ?? []) {
      keys.push({
        position: row.entry_position,
        form: row.key_normalized,
        key: row.key,
      });
    }
    if ((rows?.length ?? 0) < PAGE_ROWS) return keys;
  }
};

/**
 * Every headword and lookup key of one dictionary. The rows under a uuid never
 * change, but an import that replaces the dictionary deletes them: the caller
 * must read the sources again afterwards and check that they are the same.
 */
export const readDictionaryForms = async (
  client: SupabaseClient,
  sourceUuid: string,
): Promise<DictionaryForm[]> => [
  ...(await readHeadwords(client, sourceUuid)),
  ...(await readLookupKeys(client, sourceUuid)),
];

/** Whole entries of one dictionary, with the same warning. */
export const readWholeEntries = async (
  client: SupabaseClient,
  sourceUuid: string,
  positions: number[],
): Promise<WholeEntry[]> =>
  inParallel(
    [...batches(positions, { rows: ENTRIES_PER_REQUEST, bytes: Infinity })],
    async (wanted) => {
      const rows = await succeed(
        lexicon(client)
          .from('entries')
          .select(
            'position, headword, definition_text, equivalents(position, language, term)',
          )
          .eq('source_uuid', sourceUuid)
          .in('position', wanted),
      );
      return (rows ?? []).map((row) => ({
        position: row.position,
        headword: row.headword,
        definition: row.definition_text,
        equivalents: [...row.equivalents]
          .sort((a, b) => a.position - b.position)
          .map(({ language, term }) => ({ language, term })),
      }));
    },
  );
