/** Tibetan, Sanskrit or English. */
export type DictionaryLanguage = 'bo' | 'sa' | 'en';

/** One dictionary the caller may read. */
export type DictionaryListing = {
  slug: string;
  title: string;
  citation?: string | null;
  headwordLanguage: DictionaryLanguage;
  definitionLanguages: DictionaryLanguage[];
  machineGenerated: boolean;
  wordSearch: boolean;
  entryCount: number;
};

/** One entry, whole or as a search returns it. */
export type DictionaryEntry = {
  id: string;
  dictionary: { slug: string; title: string; citation?: string | null };
  headword: string;
  headwordLanguage: DictionaryLanguage;
  headwordNormalized: string;
  definition: string;
  equivalents: {
    language: DictionaryLanguage;
    term: string;
    normalized: string;
  }[];
};

export type DictionarySearch = {
  query: string;
  language?: DictionaryLanguage | null;
  match?: 'exact' | 'prefix' | 'words' | null;
  dictionaries?: string[] | null;
  limit?: number | null;
};

export type DictionarySearchResponse = {
  total: number;
  truncated: boolean;
  dictionaries: { slug: string; title: string; count: number }[];
  results: (DictionaryEntry & {
    match: {
      in: 'headword' | 'lookupKey' | 'equivalent' | 'definition';
      text: string;
      normalized: string;
      spellingVariant: boolean;
    };
    definitionTruncated: boolean;
    equivalentsTruncated: boolean;
  })[];
};

/** What was asked for, or why there is no answer, worded for the caller. */
export type DictionaryAnswer<T> =
  | { data: T; error: null }
  | { data: null; error: string };

/**
 * Where the dictionary tools read. The host authorizes every call, and reports a
 * refusal as an `error`, never as an empty answer.
 */
export type DictionarySource = {
  list: () => Promise<DictionaryAnswer<DictionaryListing[]>>;
  search: (
    search: DictionarySearch,
  ) => Promise<DictionaryAnswer<DictionarySearchResponse>>;
  /** Null, with no error, when there is no entry the caller may read. */
  entry: (id: string) => Promise<DictionaryAnswer<DictionaryEntry | null>>;
};
