import type { SupabaseClient } from '@supabase/supabase-js';
import { lexicon, succeed, throwIf } from './api';
import { batches } from './batches';
import { afterPrefix, type QueryForms } from './query-forms';

/** Where in an entry a query was found, best first. */
export const MATCHED_IN = [
  'headword',
  'lookupKey',
  'equivalent',
  'definition',
] as const;
export type MatchedIn = (typeof MATCHED_IN)[number];

/** One headword, lookup key, equivalent or definition that a query matches. */
export type Match = {
  slug: string;
  sourceUuid: string;
  position: number;
  in: MatchedIn;
  /** As the dictionary has it. Only a part of a long definition. */
  text: string;
  normalized: string;
  spellingVariant: boolean;
};

/** How a query is compared with headwords, lookup keys and equivalents. */
export type TermMatchMode = 'exact' | 'prefix';
/** `words` compares its words with those of the English definitions. */
export type MatchMode = TermMatchMode | 'words';

/** A dictionary to search and the language of its headwords. */
export type SearchedSource = {
  uuid: string;
  slug: string;
  headword_language: string;
};

/** The most rows the API returns to one request. */
const PAGE_ROWS = 1_000;
const PAGES_AT_ONCE = 8;
/** The most headwords, lookup keys or equivalents a prefix may match. */
export const MAX_PREFIX_ROWS = 10_000;

/** A prefix with more matches than are worth reading. */
export class TooManyMatches extends Error {}

type Row = Record<string, unknown>;

/** Where each kind of match is stored. */
const TABLES = {
  headword: {
    table: 'entries',
    position: 'position',
    text: 'headword',
    order: ['source_uuid', 'position'],
  },
  lookupKey: {
    table: 'lookup_keys',
    position: 'entry_position',
    text: 'key',
    order: ['source_uuid', 'entry_position', 'position'],
  },
  equivalent: {
    table: 'equivalents',
    position: 'entry_position',
    text: 'term',
    order: ['source_uuid', 'entry_position', 'position'],
  },
} as const;

type Read = {
  in: keyof typeof TABLES;
  forms: QueryForms;
  sources: SearchedSource[];
};

/** The tables that can hold a query, given the languages it is read in. */
const readsFor = (forms: QueryForms[], sources: SearchedSource[]): Read[] =>
  forms.flatMap((form) => {
    const ofLanguage = sources.filter(
      (source) => source.headword_language === form.language,
    );
    const reads: Read[] = [
      { in: 'headword', forms: form, sources: ofLanguage },
      { in: 'lookupKey', forms: form, sources: ofLanguage },
      // No dictionary marks Tibetan equivalents.
      {
        in: 'equivalent',
        forms: form,
        sources: form.language === 'bo' ? [] : sources,
      },
    ];
    return reads.filter((read) => read.sources.length > 0);
  });

/**
 * The rows of one read. Filters on the source's uuid, because joining it for
 * its slug reads every entry of these dictionaries.
 */
const rowsOf = (
  client: SupabaseClient,
  read: Read,
  mode: TermMatchMode,
  options?: { count: 'exact' },
) => {
  const { table, position, text } = TABLES[read.in];
  const { language, exact, variants } = read.forms;
  const column = `${text}_normalized`;
  let query = lexicon(client)
    .from(table)
    .select(`source_uuid, ${position}, ${text}, ${column}`, options)
    .in(
      'source_uuid',
      read.sources.map((source) => source.uuid),
    );
  if (read.in === 'equivalent') query = query.eq('language', language);
  if (mode === 'prefix') {
    // A range, because row-level security keeps LIKE from using the index.
    return query.gte(column, exact).lt(column, afterPrefix(exact));
  }
  // The client's own `in` doesn't escape quotes or backslashes.
  const values = [exact, ...variants].map((form) => JSON.stringify(form));
  return query.filter(column, 'in', `(${values})`);
};

const toMatch = (read: Read, row: Row): Match => {
  const { position, text } = TABLES[read.in];
  const sourceUuid = row['source_uuid'] as string;
  const normalized = row[`${text}_normalized`] as string;
  const source = read.sources.find(({ uuid }) => uuid === sourceUuid);
  if (!source) throw new Error(`A row of another source: ${sourceUuid}`);
  return {
    slug: source.slug,
    sourceUuid,
    position: row[position] as number,
    in: read.in,
    text: row[text] as string,
    normalized,
    spellingVariant: read.forms.variants.includes(normalized),
  };
};

/**
 * Everything in these dictionaries that a query matches, in no useful order.
 * An entry can appear more than once. Returns `undefined` when rows went missing
 * between requests. The caller must check that the sources are still the same:
 * a dictionary that was replaced has no rows under its old uuid.
 */
export const findMatches = async (
  client: SupabaseClient,
  queryForms: QueryForms[],
  sources: SearchedSource[],
  mode: TermMatchMode,
): Promise<Match[] | undefined> => {
  const forms =
    mode === 'prefix'
      ? queryForms.map((form) => ({ ...form, variants: [] }))
      : queryForms;
  const counted = await Promise.allSettled(
    readsFor(forms, sources).map(async (read) => {
      // Not a HEAD request, which would lose the message of an error.
      const { count, error } = await rowsOf(client, read, mode, {
        count: 'exact',
      }).limit(1);
      throwIf(error);
      return { ...read, count: count ?? 0 };
    }),
  );
  const reads = counted.flatMap((result) =>
    result.status === 'fulfilled' ? [result.value] : [],
  );
  if (mode === 'prefix') {
    // The same kind of match can come from two languages. Too many is too many,
    // even if another count ran out of time.
    for (const kind of MATCHED_IN) {
      const rows = reads
        .filter((read) => read.in === kind)
        .reduce((sum, read) => sum + read.count, 0);
      if (rows > MAX_PREFIX_ROWS) throw new TooManyMatches();
    }
  }
  for (const result of counted) {
    if (result.status === 'rejected') throw result.reason;
  }

  const pages = reads.flatMap((read) =>
    Array.from({ length: Math.ceil(read.count / PAGE_ROWS) }, (_, page) => ({
      read,
      from: page * PAGE_ROWS,
    })),
  );
  const matches: Match[] = [];
  for (const batch of batches(pages, {
    rows: PAGES_AT_ONCE,
    bytes: Infinity,
  })) {
    const found = await Promise.all(
      batch.map(async ({ read, from }) => {
        let query = rowsOf(client, read, mode);
        for (const column of TABLES[read.in].order) query = query.order(column);
        const rows = await succeed(query.range(from, from + PAGE_ROWS - 1));
        return (rows as Row[] | null)?.map((row) => toMatch(read, row)) ?? [];
      }),
    );
    matches.push(...found.flat());
  }

  const expected = reads.reduce((sum, read) => sum + read.count, 0);
  return matches.length === expected ? matches : undefined;
};
