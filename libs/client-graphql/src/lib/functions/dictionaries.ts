import { requestErrorMessage, type GraphQLClient } from '../graphql-client';
import { graphql } from '../generated';
import type {
  DictionariesQuery,
  DictionaryEntryQuery,
  SearchDictionariesQuery,
  SearchDictionariesQueryVariables,
} from '../generated/graphql';

const DICTIONARIES = graphql(`
  query Dictionaries {
    dictionaries {
      slug
      title
      citation
      headwordLanguage
      definitionLanguages
      machineGenerated
      wordSearch
      entryCount
    }
  }
`);

const SEARCH_DICTIONARIES = graphql(`
  query SearchDictionaries(
    $query: String!
    $language: DictionaryLanguage
    $match: DictionaryMatchMode
    $dictionaries: [String!]
    $limit: Int
  ) {
    searchDictionaries(
      query: $query
      language: $language
      match: $match
      dictionaries: $dictionaries
      limit: $limit
    ) {
      total
      truncated
      dictionaries {
        slug
        title
        count
      }
      results {
        id
        dictionary {
          slug
          title
          citation
        }
        headword
        headwordLanguage
        headwordNormalized
        match {
          in
          text
          normalized
          spellingVariant
        }
        definition
        definitionTruncated
        equivalents {
          language
          term
          normalized
        }
        equivalentsTruncated
      }
    }
  }
`);

const DICTIONARY_ENTRY = graphql(`
  query DictionaryEntry($id: ID!) {
    dictionaryEntry(id: $id) {
      id
      dictionary {
        slug
        title
        citation
      }
      headword
      headwordLanguage
      headwordNormalized
      definition
      equivalents {
        language
        term
        normalized
      }
    }
  }
`);

/** What was asked for, or why there is no answer. */
export type DictionaryAnswer<T> =
  | { data: T; error: null }
  | { data: null; error: string };

type RequestArgs = { client: GraphQLClient; signal?: AbortSignal };

/** Never throws: a refusal or failure comes back as the API worded it. */
const answered = async <T>(
  request: Promise<T>,
): Promise<DictionaryAnswer<T>> => {
  try {
    return { data: await request, error: null };
  } catch (error) {
    console.error('Error reading the dictionaries:', error);
    return { data: null, error: requestErrorMessage(error) };
  }
};

/** The third-party dictionaries the client's user may read. */
export const getDictionaries = ({
  client,
  signal,
}: RequestArgs): Promise<DictionaryAnswer<DictionariesQuery['dictionaries']>> =>
  answered(
    client
      .request(DICTIONARIES, undefined, { signal })
      .then((response) => response.dictionaries),
  );

/** Look a word up in the third-party dictionaries the client's user may read. */
export const searchDictionaries = ({
  client,
  signal,
  ...search
}: RequestArgs & SearchDictionariesQueryVariables): Promise<
  DictionaryAnswer<SearchDictionariesQuery['searchDictionaries']>
> =>
  answered(
    client
      .request(SEARCH_DICTIONARIES, search, { signal })
      .then((response) => response.searchDictionaries),
  );

/** One dictionary entry, whole. Its `data` is null, with no error, when there is none. */
export const getDictionaryEntry = ({
  client,
  signal,
  id,
}: RequestArgs & { id: string }): Promise<
  DictionaryAnswer<DictionaryEntryQuery['dictionaryEntry']>
> =>
  answered(
    client
      .request(DICTIONARY_ENTRY, { id }, { signal })
      .then((response) => response.dictionaryEntry),
  );
