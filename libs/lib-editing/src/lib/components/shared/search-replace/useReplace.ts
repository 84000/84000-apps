'use client';

import {
  replace,
  replaceInGlossaryDefinitions,
  type GraphQLClient,
  type ReplacedGlossaryDefinition,
  type ReplacedPassage,
} from '@eightyfourthousand/client-graphql';
import type { SearchActionContext } from '@eightyfourthousand/lib-search';
import { useEffect, useRef, useState } from 'react';
import type { useActiveOccurrence } from './useActiveOccurrence';
import {
  occurrencesInDefinition,
  type useDefinitionOccurrences,
} from './useDefinitionOccurrences';

const REPLACE_CHUNK_SIZE = 200;

/** What went wrong, to follow with another sentence. */
const reasonOf = (error: unknown) => {
  const message = error instanceof Error ? error.message : error;
  return typeof message === 'string' && message
    ? message.replace(/\.$/, '')
    : 'unknown error';
};

const plural = (count: number, noun: string) =>
  `${count} ${noun}${count === 1 ? '' : 's'}`;

/** Runs a replace of the active occurrence, or of every one, and settles it. */
export const useReplace = ({
  active,
  client,
  definitions,
  onDefinitionsReplaced,
  onPassagesReplaced,
  replaceText,
  searchContext,
  workUuid,
}: {
  active: ReturnType<typeof useActiveOccurrence>;
  client: GraphQLClient;
  definitions: ReturnType<typeof useDefinitionOccurrences>;
  onDefinitionsReplaced?: (entries: ReplacedGlossaryDefinition[]) => void;
  onPassagesReplaced?: (passages: ReplacedPassage[]) => Promise<void> | void;
  replaceText: string;
  searchContext: SearchActionContext;
  workUuid?: string;
}) => {
  const [replacing, setReplacing] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const { passageOccurrences, searchQuery, useRegex } = searchContext;

  // What went wrong with one search says nothing about the next.
  const search = `${useRegex} ${searchQuery}`;
  const [prevSearch, setPrevSearch] = useState(search);
  if (search !== prevSearch) {
    setPrevSearch(search);
    setFailure(null);
  }

  // The query can change while a replace runs; its place is then a new one.
  const searchRef = useRef(search);
  useEffect(() => {
    searchRef.current = search;
  }, [search]);
  const goToDefinition = (place: number | null) => {
    if (searchRef.current === search) active.goToDefinition(place);
  };

  /** Replaces in definitions, and takes in what is stored after it. */
  const replaceDefinitions = async (
    occurrence?: Parameters<
      typeof replaceInGlossaryDefinitions
    >[0]['occurrence'],
  ) => {
    const result = await replaceInGlossaryDefinitions({
      client,
      workUuid: workUuid ?? '',
      searchText: searchQuery,
      replaceText,
      occurrence,
    });
    if (result.success) {
      definitions.adopt(result.entries);
      onDefinitionsReplaced?.(result.entries);
      // Others may have changed entries that this did not write.
      if (!occurrence) await definitions.reload();
      return { entries: result.entries, problem: null };
    }
    console.error('Replace in glossary definitions failed:', result.error);
    // Show what is stored now, whoever changed it.
    await definitions.reload();
    const problem = result.outcomeUnknown
      ? `No answer came back, so glossary definitions may or may not have been changed (${reasonOf(result.error)}). Reload the page to see them as they are.`
      : result.stale
        ? 'No glossary definition was changed: one was edited by someone else meanwhile. They have been read again.'
        : `No glossary definition was changed: ${reasonOf(result.error)}.`;
    return { entries: [], problem };
  };

  const replaceAll = async () => {
    const replaced: ReplacedPassage[] = [];
    let occurrences = 0;
    let problem: string | null = null;
    // A request that failed may have been carried out all the same.
    let unknown = false;
    const targetUuids = [
      ...new Set(passageOccurrences.map(({ passageUuid }) => passageUuid)),
    ];
    for (let i = 0; i < targetUuids.length; i += REPLACE_CHUNK_SIZE) {
      try {
        const response = await replace({
          client,
          searchText: searchQuery,
          replaceText,
          targetUuids: targetUuids.slice(i, i + REPLACE_CHUNK_SIZE),
          useRegex,
        });
        if (!response.success) {
          problem = `${reasonOf(response.error)}.`;
        } else {
          replaced.push(...response.passages);
          occurrences += response.replacedOccurrenceCount;
        }
      } catch (error) {
        problem = `${reasonOf(error)}.`;
        unknown = true;
      }
      if (problem) break;
    }
    await onPassagesReplaced?.(replaced);

    const done = [
      occurrences
        ? `${plural(occurrences, 'occurrence')} in passages ${occurrences === 1 ? 'was' : 'were'} already replaced.`
        : '',
      unknown ? 'The passages sent last may have been changed too.' : '',
    ].filter(Boolean);
    if (problem) {
      console.error('Replace failed:', problem);
      if (definitions.occurrences.length) {
        done.push('No glossary definition was changed.');
      }
      setFailure(['Replace failed:', problem, ...done].join(' '));
    } else if (definitions.occurrences.length) {
      const result = await replaceDefinitions();
      if (result.problem) {
        if (!done.length) done.push('No passage was changed.');
        setFailure([result.problem, ...done].join(' '));
      }
    }
    goToDefinition(null);
    await searchContext.refreshSearch({
      nextSelection: { kind: 'index', index: 0 },
    });
  };

  const replaceActiveDefinition = async () => {
    const { definition } = active;
    if (!definition) return;
    const { entry, start } = definition;
    const { entries, problem } = await replaceDefinitions({
      entryUuid: entry.uuid,
      start,
      definition: entry.definition,
    });
    if (problem) {
      setFailure(problem);
      return;
    }
    // On to the next one, past the text just written.
    const written = entries.find(({ uuid }) => uuid === entry.uuid);
    const passed = occurrencesInDefinition(
      // Not among the entries when the text was replaced with itself.
      {
        ...entry,
        definition: written ? (written.definition ?? '') : entry.definition,
      },
      searchQuery,
    ).filter((each) => each.start < start + replaceText.length).length;
    goToDefinition(
      definitions.occurrences.findIndex(
        (each) => each.entry.uuid === entry.uuid,
      ) + passed,
    );
    await searchContext.refreshSearch();
  };

  const replaceActivePassage = async () => {
    const { passage } = active;
    if (!passage) return;
    // Target only the active passage and use its exact position as the cursor.
    const response = await replace({
      client,
      searchText: searchQuery,
      replaceText,
      targetUuids: [passage.passageUuid],
      cursorPassageUuid: passage.passageUuid,
      cursorStart: passage.start,
      useRegex,
    }).catch(async (error: unknown) => {
      console.error('Replace failed:', error);
      setFailure(
        `Replace failed: ${reasonOf(error)}. The passage may have been changed all the same.`,
      );
      await searchContext.refreshSearch();
      return null;
    });
    if (!response) return;
    if (!response.success) {
      throw new Error(response.error ?? 'unknown error');
    }

    await onPassagesReplaced?.(response.passages);

    // The mutation looks only in this passage, and round to its start, so take
    // its next match just when that is further on. The list as it was gives the
    // rest: this passage can drop out of the next one.
    const at = searchContext.activeOccurrenceIndex;
    const onward = response.nextOccurrenceStart;
    const following = !response.replacedOccurrenceCount
      ? passageOccurrences[at + 1]
      : onward != null && onward >= passage.start + replaceText.length
        ? { passageUuid: passage.passageUuid, start: onward }
        : passageOccurrences
            .slice(at + 1)
            .find((each) => each.passageUuid !== passage.passageUuid);
    // Past the last one in passages come the definitions.
    if (!following && definitions.occurrences.length) {
      goToDefinition(0);
    }

    await searchContext.refreshSearch({
      nextSelection: following
        ? {
            kind: 'cursor',
            passageUuid: following.passageUuid,
            start: following.start,
          }
        : // With nothing further on, round to the start again.
          { kind: 'index', index: 0 },
    });
  };

  const run = async (action: () => Promise<void>) => {
    setReplacing(true);
    setFailure(null);
    try {
      await action();
    } catch (error) {
      console.error('Replace failed:', error);
      setFailure(`Replace failed: ${reasonOf(error)}.`);
    } finally {
      setReplacing(false);
    }
  };

  return {
    replacing,
    failure,
    replaceAll: () => run(replaceAll),
    replaceActive: () =>
      run(active.definition ? replaceActiveDefinition : replaceActivePassage),
  };
};
