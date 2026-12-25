import type { SupabaseClient } from '@supabase/supabase-js';
import { DictionaryRequestError, lexicon, succeed } from './api';
import type { Match } from './matches';
import type { LexiconLanguage } from './query-forms';

/** The most entries a search by words may match, as `search_definitions` has it. */
const MAX_WORD_MATCHES = 10_000;

/** What the database function `lexicon.search_definitions` returns. */
type Answer = {
  problem: 'no_word' | 'too_many' | null;
  total: number | null;
  dictionaries: { slug: string; count: number }[];
  matches: {
    slug: string;
    source_uuid: string;
    position: number;
    text: string;
  }[];
};

/** Whether a search by words covers a dictionary: only English is indexed. */
export const hasEnglishDefinitions = (source: {
  definition_languages: LexiconLanguage[];
}) => source.definition_languages.includes('en');

/**
 * The entries of these dictionaries whose definition holds every word of the
 * query, best first, counted for each dictionary.
 */
export const findByWords = async (
  client: SupabaseClient,
  query: string,
  slugs: string[],
  limit: number,
): Promise<{ best: Match[]; counts: Map<string, number> }> => {
  const answer = (await succeed(
    lexicon(client).rpc('search_definitions', {
      search_text: query,
      dictionaries: slugs,
      max_results: limit,
    }),
  )) as Answer;
  if (answer.problem === 'no_word') {
    throw new DictionaryRequestError(
      `"${query}" has no word to look for: it needs a letter or a digit.`,
    );
  }
  if (answer.problem === 'too_many') {
    throw new DictionaryRequestError(
      `More than ${MAX_WORD_MATCHES.toLocaleString('en-US')} definitions hold "${query}". Add another word, or name a dictionary.`,
    );
  }
  return {
    best: answer.matches.map(({ slug, source_uuid, position, text }) => ({
      slug,
      sourceUuid: source_uuid,
      position,
      in: 'definition',
      text,
      normalized: text,
      spellingVariant: false,
    })),
    counts: new Map(
      answer.dictionaries.map(({ slug, count }) => [slug, count]),
    ),
  };
};
