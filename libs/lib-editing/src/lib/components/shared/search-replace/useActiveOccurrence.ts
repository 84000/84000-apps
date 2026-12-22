'use client';

import type { SearchActionContext } from '@eightyfourthousand/lib-search';
import { useCallback, useState } from 'react';
import type { DefinitionOccurrence } from './useDefinitionOccurrences';

/**
 * The occurrence a replace acts on, stepping through the passages' first and
 * the definitions' after them. The search keeps the place among the passages.
 */
export const useActiveOccurrence = (
  searchContext: SearchActionContext,
  definitions: DefinitionOccurrence[],
) => {
  const {
    activeOccurrence,
    activeOccurrenceIndex,
    moveActiveOccurrence,
    passageOccurrences,
    searchQuery,
    setActiveOccurrenceIndex,
    useRegex,
  } = searchContext;
  const passages = passageOccurrences.length;
  // The place among the definitions, or null while it is among the passages.
  const [place, setPlace] = useState<number | null>(null);

  // A new search starts from its first occurrence.
  const search = `${useRegex} ${searchQuery}`;
  const [prevSearch, setPrevSearch] = useState(search);
  if (search !== prevSearch) {
    setPrevSearch(search);
    setPlace(null);
  }

  const inDefinitions =
    definitions.length > 0 && (place !== null || passages === 0);
  const index = inDefinitions
    ? Math.min(place ?? 0, definitions.length - 1)
    : activeOccurrenceIndex;

  const move = useCallback(
    (direction: 'next' | 'previous') => {
      const step = direction === 'next' ? 1 : -1;
      if (!inDefinitions) {
        if (step === 1 && index >= passages - 1 && definitions.length) {
          setPlace(0);
        } else {
          moveActiveOccurrence(direction);
        }
      } else if (index + step >= 0) {
        setPlace(Math.min(index + step, definitions.length - 1));
      } else if (passages) {
        setPlace(null);
        setActiveOccurrenceIndex(passages - 1);
      }
    },
    [
      definitions.length,
      inDefinitions,
      index,
      moveActiveOccurrence,
      passages,
      setActiveOccurrenceIndex,
    ],
  );

  return {
    /** The active occurrence, when it is in a definition. */
    definition: inDefinitions ? definitions[index] : undefined,
    /** The active occurrence, when it is in a passage. */
    passage: inDefinitions ? undefined : activeOccurrence,
    /** Its place among all of them, from 0. */
    index: inDefinitions ? passages + index : index,
    total: passages + definitions.length,
    move,
    /** Go to a place among the definitions, or with null among the passages. */
    goToDefinition: setPlace,
  };
};
