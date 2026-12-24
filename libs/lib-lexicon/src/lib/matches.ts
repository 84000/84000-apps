import type { SupabaseClient } from '@supabase/supabase-js';
import { lexicon, succeed, throwIf } from './api';
import { batches } from './batches';
import { afterPrefix, type QueryForms } from './query-forms';

/** Where in an entry a query was found, best first. */
export const MATCHED_IN = ['headword', 'lookupKey', 'equivalent'] as const;
export type MatchedIn = (typeof MATCHED_IN)[number];

/** One headword, lookup key or equivalent that a query matches. */
export type Match = {
  slug: string;
  sourceUuid: string;
  position: number;
  in: MatchedIn;
  /** As the dictionary has it. */
  text: string;
  normalized: string;
  spellingVariant: boolean;
};

export type MatchMode = 'exact' | 'prefix';

/** A dictionary to search and the language of its headwords. */
export type SearchedSource = { slug: string; headword_language: string };

/** The most rows the API returns to one request. */
const PAGE_ROWS = 1_000;
const PAGES_AT_ONCE = 8;
/** The most headwords, lookup keys or equivalents a prefix may match. */
export const MAX_PREFIX_ROWS = 10_000;

/** A prefix with more matches than are worth reading. */
export class TooManyMatches extends Error {}

type Row = Record<string, unknown>;
type Parent = { uuid: string; slug: string };

/** Where each kind of match is stored. */
const TABLES = {
  headword: {
    table: 'entries',
    position: 'position',
    text: 'headword',
    source: 'sources!inner(uuid, slug)',
    slug: 'sources.slug',
    order: ['source_uuid', 'position'],
  },
  lookupKey: {
    table: 'lookup_keys',
    position: 'entry_position',
    text: 'key',
    source: 'entries!inner(sources!inner(uuid, slug))',
    slug: 'entries.sources.slug',
    order: ['source_uuid', 'entry_position', 'position'],
  },
  equivalent: {
    table: 'equivalents',
    position: 'entry_position',
    text: 'term',
    source: 'entries!inner(sources!inner(uuid, slug))',
    slug: 'entries.sources.slug',
    order: ['source_uuid', 'entry_position', 'position'],
  },
} as const;

type Read = { in: MatchedIn; forms: QueryForms; slugs: string[] };

/** The tables that can hold a query, given the languages it is read in. */
const readsFor = (forms: QueryForms[], sources: SearchedSource[]): Read[] =>
  forms.flatMap((form) => {
    const ofLanguage = sources
      .filter((source) => source.headword_language === form.language)
      .map((source) => source.slug);
    const all = sources.map((source) => source.slug);
    const reads: Read[] = [
      { in: 'headword', forms: form, slugs: ofLanguage },
      { in: 'lookupKey', forms: form, slugs: ofLanguage },
      // No dictionary marks Tibetan equivalents.
      {
        in: 'equivalent',
        forms: form,
        slugs: form.language === 'bo' ? [] : all,
      },
    ];
    return reads.filter((read) => read.slugs.length > 0);
  });

/** The rows of one read. Joins the source, so a slug is resolved with its rows. */
const rowsOf = (
  client: SupabaseClient,
  read: Read,
  mode: MatchMode,
  options?: { count: 'exact' },
) => {
  const { table, position, text, source, slug } = TABLES[read.in];
  const { language, exact, variants } = read.forms;
  const column = `${text}_normalized`;
  let query = lexicon(client)
    .from(table)
    .select(`${position}, ${text}, ${column}, ${source}`, options)
    .in(slug, read.slugs);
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
  const entry = (row['entries'] ?? row) as { sources: Parent };
  const normalized = row[`${text}_normalized`] as string;
  return {
    slug: entry.sources.slug,
    sourceUuid: entry.sources.uuid,
    position: row[position] as number,
    in: read.in,
    text: row[text] as string,
    normalized,
    spellingVariant: read.forms.variants.includes(normalized),
  };
};

/**
 * Everything in these dictionaries that a query matches, in no useful order.
 * An entry can appear more than once. Returns `undefined` when the data changed
 * between requests, so the answer would be incomplete.
 */
export const findMatches = async (
  client: SupabaseClient,
  queryForms: QueryForms[],
  sources: SearchedSource[],
  mode: MatchMode,
): Promise<Match[] | undefined> => {
  const forms =
    mode === 'prefix'
      ? queryForms.map((form) => ({ ...form, variants: [] }))
      : queryForms;
  const candidates = readsFor(forms, sources);
  if (mode === 'prefix') {
    // Looks for one row past the limit first: where there is one, finding it is
    // quicker than counting every match.
    const past = await Promise.allSettled(
      candidates.map((read) =>
        succeed(
          rowsOf(client, read, mode).range(MAX_PREFIX_ROWS, MAX_PREFIX_ROWS),
        ),
      ),
    );
    // One hit settles it, even if another of these ran out of time.
    if (
      past.some((look) => look.status === 'fulfilled' && look.value?.length)
    ) {
      throw new TooManyMatches();
    }
    for (const look of past) if (look.status === 'rejected') throw look.reason;
  }
  const reads = await Promise.all(
    candidates.map(async (read) => {
      // Not a HEAD request, which would lose the message of an error.
      const { count, error } = await rowsOf(client, read, mode, {
        count: 'exact',
      }).limit(1);
      throwIf(error);
      return { ...read, count: count ?? 0 };
    }),
  );
  if (mode === 'prefix') {
    // The same kind of match can come from two languages.
    for (const kind of MATCHED_IN) {
      const rows = reads
        .filter((read) => read.in === kind)
        .reduce((sum, read) => sum + read.count, 0);
      if (rows > MAX_PREFIX_ROWS) throw new TooManyMatches();
    }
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
  const versions = new Map(matches.map((m) => [m.slug, m.sourceUuid]));
  const changed =
    matches.length !== expected ||
    matches.some((m) => versions.get(m.slug) !== m.sourceUuid);
  return changed ? undefined : matches;
};
