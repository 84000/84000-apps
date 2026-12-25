import type { SupabaseClient } from '@supabase/supabase-js';
import { DictionaryRequestError, lexicon, succeed, throwIf } from './api';
import { findByWords, hasEnglishDefinitions } from './definition-words';
import { isLiveSlug } from './load';
import {
  findMatches,
  MATCHED_IN,
  MAX_PREFIX_ROWS,
  TooManyMatches,
  type Match,
  type MatchMode,
  type TermMatchMode,
} from './matches';
import { queryForms, type LexiconLanguage } from './query-forms';

/** A dictionary the caller can read. */
export type DictionarySource = {
  slug: string;
  title: string;
  citation: string | null;
  headwordLanguage: LexiconLanguage;
  definitionLanguages: LexiconLanguage[];
  /** No editor compiled or checked its entries. */
  machineGenerated: boolean;
  /** `words` searches its definitions. */
  wordSearch: boolean;
};

export type EntryEquivalent = {
  language: LexiconLanguage;
  term: string;
  normalized: string;
};

/** One dictionary entry, whole. */
export type DictionaryEntry = {
  /** Stays the same when the dictionary is imported again from the same files. */
  id: string;
  dictionary: Pick<DictionarySource, 'slug' | 'title' | 'citation'>;
  headword: string;
  headwordLanguage: LexiconLanguage;
  headwordNormalized: string;
  definition: string;
  equivalents: EntryEquivalent[];
};

export type EntryMatch = Pick<
  Match,
  'in' | 'text' | 'normalized' | 'spellingVariant'
>;

export type DictionarySearch = {
  query: string;
  /** Searched in every language the query's script allows when not given. */
  language?: LexiconLanguage;
  match?: MatchMode;
  /** Slugs. Every readable dictionary when empty or not given. */
  dictionaries?: string[];
  limit?: number;
};

export type DictionarySearchResults = {
  /** Every entry that matches, each counted once. */
  total: number;
  truncated: boolean;
  /** The dictionaries with a match, by slug. */
  dictionaries: { slug: string; title: string; count: number }[];
  results: (DictionaryEntry & { match: EntryMatch })[];
};

export const DEFAULT_SEARCH_LIMIT = 20;
export const MAX_SEARCH_LIMIT = 100;
export const MAX_QUERY_LENGTH = 500;
/** Searches again when an import replaces a dictionary halfway through one. */
const ATTEMPTS = 3;

type SourceRow = {
  uuid: string;
  slug: string;
  title: string;
  citation: string | null;
  headword_language: LexiconLanguage;
  definition_languages: LexiconLanguage[];
  machine_generated: boolean;
};
type EntryRow = {
  position: number;
  headword: string;
  headword_normalized: string;
  definition_text: string;
  equivalents: {
    position: number;
    language: LexiconLanguage;
    term: string;
    term_normalized: string;
  }[];
};

const SOURCE_COLUMNS =
  'uuid, slug, title, citation, headword_language, definition_languages, machine_generated';
const ENTRY_COLUMNS =
  'position, headword, headword_normalized, definition_text, equivalents(position, language, term, term_normalized)';

/** By code point, so the order never depends on the machine's locale. */
const compare = <T extends string | number>(a: T, b: T) =>
  a < b ? -1 : a > b ? 1 : 0;

const readSources = async (client: SupabaseClient): Promise<SourceRow[]> => {
  const rows = await succeed(
    lexicon(client).from('sources').select(SOURCE_COLUMNS),
  );
  return ((rows ?? []) as SourceRow[])
    .filter((source) => isLiveSlug(source.slug))
    .sort((a, b) => compare(a.slug, b.slug));
};

/** The dictionaries this client can read, by slug, with their entry counts. */
export const listDictionaries = async (
  client: SupabaseClient,
): Promise<(DictionarySource & { entryCount: number })[]> =>
  Promise.all(
    (await readSources(client)).map(async (source) => {
      // Not a HEAD request, which would lose the message of an error.
      const { count, error } = await lexicon(client)
        .from('entries')
        .select('position, sources!inner(slug)', { count: 'exact' })
        .eq('sources.slug', source.slug)
        .limit(1);
      throwIf(error);
      return {
        slug: source.slug,
        title: source.title,
        citation: source.citation,
        headwordLanguage: source.headword_language,
        definitionLanguages: source.definition_languages,
        machineGenerated: source.machine_generated,
        wordSearch: hasEnglishDefinitions(source),
        entryCount: count ?? 0,
      };
    }),
  );

const toEntry = (source: SourceRow, row: EntryRow): DictionaryEntry => ({
  id: `${source.slug}:${row.position}`,
  dictionary: {
    slug: source.slug,
    title: source.title,
    citation: source.citation,
  },
  headword: row.headword,
  headwordLanguage: source.headword_language,
  headwordNormalized: row.headword_normalized,
  definition: row.definition_text,
  equivalents: [...row.equivalents]
    .sort((a, b) => a.position - b.position)
    .map(({ language, term, term_normalized: normalized }) => ({
      language,
      term,
      normalized,
    })),
});

/** Entries of one dictionary, read with its details in a single request. */
const readEntries = async (
  client: SupabaseClient,
  slug: string,
  positions: number[],
): Promise<{ sourceUuid?: string; entries: DictionaryEntry[] }> => {
  const rows = await succeed(
    lexicon(client)
      .from('sources')
      .select(`${SOURCE_COLUMNS}, entries(${ENTRY_COLUMNS})`)
      .eq('slug', slug)
      .in('entries.position', positions),
  );
  const [source] = (rows ?? []) as unknown as (SourceRow & {
    entries: EntryRow[];
  })[];
  return {
    sourceUuid: source?.uuid,
    entries: source?.entries.map((row) => toEntry(source, row)) ?? [],
  };
};

/** The entry with this id, or null when the client can't read one. */
export const getDictionaryEntry = async (
  client: SupabaseClient,
  id: string,
): Promise<DictionaryEntry | null> => {
  const [, slug, digits] =
    /^([a-z0-9-]+):(0|[1-9]\d{0,8})$/.exec(id.trim()) ?? [];
  if (!slug || !isLiveSlug(slug)) return null;
  const { entries } = await readEntries(client, slug, [Number(digits)]);
  return entries[0] ?? null;
};

const byRank = (a: Match, b: Match): number =>
  Number(a.spellingVariant) - Number(b.spellingVariant) ||
  MATCHED_IN.indexOf(a.in) - MATCHED_IN.indexOf(b.in) ||
  a.normalized.length - b.normalized.length ||
  compare(a.normalized, b.normalized) ||
  compare(a.slug, b.slug) ||
  a.position - b.position ||
  compare(a.text, b.text);

/** Each entry's best match, best first. */
const ranked = (matches: Match[]): Match[] => {
  const best = new Map<string, Match>();
  for (const match of [...matches].sort(byRank)) {
    const id = `${match.slug}:${match.position}`;
    if (!best.has(id)) best.set(id, match);
  }
  return [...best.values()];
};

/** The entries of these matches, or undefined when a dictionary changed since. */
const readMatched = async (
  client: SupabaseClient,
  matches: Match[],
): Promise<DictionarySearchResults['results'] | undefined> => {
  const slugs = [...new Set(matches.map((match) => match.slug))];
  const entries = new Map<string, DictionaryEntry>();
  const complete = await Promise.all(
    slugs.map(async (slug) => {
      const wanted = matches.filter((match) => match.slug === slug);
      const read = await readEntries(
        client,
        slug,
        wanted.map((match) => match.position),
      );
      for (const entry of read.entries) entries.set(entry.id, entry);
      return (
        read.sourceUuid === wanted[0].sourceUuid &&
        read.entries.length === wanted.length
      );
    }),
  );
  if (complete.includes(false)) return undefined;
  return matches.flatMap((match) => {
    const entry = entries.get(`${match.slug}:${match.position}`);
    const { in: matchedIn, text, normalized, spellingVariant } = match;
    return entry
      ? [
          {
            ...entry,
            match: { in: matchedIn, text, normalized, spellingVariant },
          },
        ]
      : [];
  });
};

const checked = (search: DictionarySearch) => {
  const query = search.query.trim();
  const limit = search.limit ?? DEFAULT_SEARCH_LIMIT;
  if (!query) {
    throw new DictionaryRequestError('A query is needed: it was blank.');
  }
  if (query.length > MAX_QUERY_LENGTH) {
    throw new DictionaryRequestError(
      `The query is longer than ${MAX_QUERY_LENGTH} characters. Look up one word or phrase.`,
    );
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_SEARCH_LIMIT) {
    throw new DictionaryRequestError(
      `The limit must be a whole number from 1 to ${MAX_SEARCH_LIMIT}.`,
    );
  }
  if (search.match === 'words' && (search.language ?? 'en') !== 'en') {
    throw new DictionaryRequestError(
      '`words` searches English definitions, so the language must be `en` or left out.',
    );
  }
  return { query, limit };
};

/** Whether these dictionaries are all still there, none of them replaced. */
const unchanged = async (client: SupabaseClient, sources: SourceRow[]) => {
  const now = new Set((await readSources(client)).map(({ uuid }) => uuid));
  return sources.every(({ uuid }) => now.has(uuid));
};

const chosenSources = (sources: SourceRow[], slugs: string[] = []) => {
  const unknown = slugs.filter(
    (slug) => !sources.some((source) => source.slug === slug),
  );
  if (unknown.length > 0) {
    const valid = sources.map((source) => source.slug).join(', ');
    throw new DictionaryRequestError(
      `No such dictionary: ${unknown.join(', ')}. The dictionaries you can search: ${valid || 'none'}.`,
    );
  }
  return slugs.length > 0
    ? sources.filter((source) => slugs.includes(source.slug))
    : sources;
};

/** The sources among these that a search by words covers. */
const sourcesWithEnglish = (sources: SourceRow[], readable: SourceRow[]) => {
  const searched = sources.filter(hasEnglishDefinitions);
  if (searched.length === 0 && sources.length > 0) {
    const valid = readable.filter(hasEnglishDefinitions);
    throw new DictionaryRequestError(
      `\`words\` searches only dictionaries with English definitions: ${valid.map(({ slug }) => slug).join(', ') || 'none that you can read'}.`,
    );
  }
  return searched;
};

/** The best matches, and how many entries of each dictionary match. */
type Found = { best: Match[]; counts: Map<string, number> };

const findByTerm = async (
  client: SupabaseClient,
  { query, language }: DictionarySearch,
  mode: TermMatchMode,
  sources: SourceRow[],
  limit: number,
): Promise<Found | undefined> => {
  const matches = await findMatches(
    client,
    queryForms(query, language),
    sources,
    mode,
  ).catch((error: unknown) => {
    if (!(error instanceof TooManyMatches)) throw error;
    throw new DictionaryRequestError(
      `The prefix "${query}" matches more than ${MAX_PREFIX_ROWS.toLocaleString('en-US')} headwords, lookup keys or equivalents. Use a longer prefix, or name a language or a dictionary.`,
    );
  });
  if (!matches) return undefined;
  const best = ranked(matches);
  const counts = new Map<string, number>();
  for (const { slug } of best) counts.set(slug, (counts.get(slug) ?? 0) + 1);
  return { best: best.slice(0, limit), counts };
};

/**
 * Looks a word up in the dictionaries this client can read. Throws a
 * {@link DictionaryRequestError} for a search that can't be answered.
 */
export const searchDictionaries = async (
  client: SupabaseClient,
  search: DictionarySearch,
): Promise<DictionarySearchResults> => {
  const { query, limit } = checked(search);
  const { language, match: mode = 'exact', dictionaries } = search;

  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    const readable = await readSources(client);
    const chosen = chosenSources(readable, dictionaries);
    const sources =
      mode === 'words' ? sourcesWithEnglish(chosen, readable) : chosen;
    const found =
      mode === 'words'
        ? await findByWords(
            client,
            query,
            sources.map(({ slug }) => slug),
            limit,
          )
        : await findByTerm(client, { query, language }, mode, sources, limit);
    if (!found) continue;
    const [results, settled] = await Promise.all([
      readMatched(client, found.best),
      unchanged(client, sources),
    ]);
    if (!results || !settled) continue;
    const counted = sources.flatMap(({ slug, title }) => {
      const count = found.counts.get(slug);
      return count ? [{ slug, title, count }] : [];
    });
    const total = counted.reduce((sum, { count }) => sum + count, 0);
    return {
      total,
      truncated: total > results.length,
      dictionaries: counted,
      results,
    };
  }
  throw new DictionaryRequestError(
    'A dictionary was being replaced during the search. Try again shortly.',
  );
};
