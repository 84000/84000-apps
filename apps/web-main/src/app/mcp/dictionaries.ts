import type { DictionarySource } from '@eightyfourthousand/lib-agent';
import {
  createBearerGraphQLClient,
  getDictionaries,
  getDictionaryEntry,
  searchDictionaries,
} from '@eightyfourthousand/client-graphql/ssr';

const TIMEOUT_MS = 60_000;

/**
 * The dictionaries for one request. Like the snapshots, it calls api-graphql
 * with the caller's own `Authorization` header, which authorizes every call
 * there and decides which dictionaries they may read.
 */
export const dictionarySource = (
  authorization: string,
  requestSignal: AbortSignal,
): DictionarySource => {
  const client = createBearerGraphQLClient(authorization);
  const request = () => ({
    client,
    signal: AbortSignal.any([requestSignal, AbortSignal.timeout(TIMEOUT_MS)]),
  });
  return {
    list: () => getDictionaries(request()),
    search: (search) => searchDictionaries({ ...request(), ...search }),
    entry: (id) => getDictionaryEntry({ ...request(), id }),
  };
};
