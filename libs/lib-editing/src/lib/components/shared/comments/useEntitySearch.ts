'use client';

import {
  createGraphQLClient,
  searchEntities,
  type EntitySearchResult,
  type EntitySearchResultType,
} from '@eightyfourthousand/client-graphql';
import { useEffect, useState } from 'react';

const DEBOUNCE_MS = 300;

type Answer = { key: string; results: EntitySearchResult[] };

/**
 * Debounced entity search of one kind: works across the library, or a work's
 * passages when `workUuid` is given. Empty until there is a query; while a
 * new query runs, the last answer stays.
 */
export const useEntitySearch = (
  query: string,
  type: EntitySearchResultType,
  workUuid?: string,
) => {
  const text = query.trim();
  const key = `${type}\u0000${workUuid ?? ''}\u0000${text}`;
  const [answer, setAnswer] = useState<Answer>({ key: '', results: [] });

  useEffect(() => {
    if (!text) return;

    let current = true;
    const timer = setTimeout(async () => {
      const matches = await searchEntities({
        client: createGraphQLClient(),
        query: text,
        workUuid,
        types: [type],
        limit: 8,
      });
      // A later query has replaced this one.
      if (current) {
        setAnswer({
          key,
          results: matches.filter((match) => match.type === type),
        });
      }
    }, DEBOUNCE_MS);

    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [key, text, type, workUuid]);

  if (!text) return { results: [], loading: false };
  return { results: answer.results, loading: answer.key !== key };
};
