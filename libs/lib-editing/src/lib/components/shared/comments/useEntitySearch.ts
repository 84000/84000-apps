'use client';

import {
  createGraphQLClient,
  searchEntities,
  type EntitySearchResult,
  type EntitySearchResultType,
} from '@eightyfourthousand/client-graphql';
import { useEffect, useState } from 'react';

const DEBOUNCE_MS = 300;

/**
 * Debounced entity search of one kind: works across the library, or a work's
 * passages when `workUuid` is given. Empty until there is a query.
 */
export const useEntitySearch = (
  query: string,
  type: EntitySearchResultType,
  workUuid?: string,
) => {
  const [results, setResults] = useState<EntitySearchResult[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const text = query.trim();
    if (!text) {
      setResults([]);
      setLoading(false);
      return;
    }

    let current = true;
    setLoading(true);
    const timer = setTimeout(async () => {
      const matches = await searchEntities({
        client: createGraphQLClient(),
        query: text,
        workUuid,
        types: [type],
        limit: 8,
      });
      // A later query has replaced this one.
      if (!current) return;
      setResults(matches.filter((match) => match.type === type));
      setLoading(false);
    }, DEBOUNCE_MS);

    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query, type, workUuid]);

  return { results, loading };
};
