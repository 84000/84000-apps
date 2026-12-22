'use client';

import {
  createGraphQLClient,
  type ReplacedGlossaryDefinition,
  type ReplacedPassage,
} from '@eightyfourthousand/client-graphql';
import {
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Input,
} from '@eightyfourthousand/design-system';
import type { SearchActionContext } from '@eightyfourthousand/lib-search';
import { ChevronDownIcon, ChevronRightIcon } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { DefinitionOccurrencePreview } from './search-replace/DefinitionOccurrencePreview';
import { useActiveOccurrence } from './search-replace/useActiveOccurrence';
import { useDefinitionOccurrences } from './search-replace/useDefinitionOccurrences';
import { useReplace } from './search-replace/useReplace';

/** Strip diacritics and case, roughly as the search's `unaccent` + `ilike` do. */
const fold = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/**
 * Whether the search could have matched `text` loosely, the way the server
 * search does (accent- and case-insensitive), as opposed to the exact,
 * case-sensitive occurrences replace acts on.
 */
const looselyMatches = (text: string, query: string, useRegex: boolean) => {
  if (!useRegex) {
    return fold(text).includes(fold(query));
  }
  try {
    return new RegExp(fold(query), 'i').test(fold(text));
  } catch {
    return false;
  }
};

export interface SearchReplacePanelProps {
  canReplace: boolean;
  onDefinitionsReplaced?: (entries: ReplacedGlossaryDefinition[]) => void;
  onPassagesReplaced?: (passages: ReplacedPassage[]) => Promise<void> | void;
  replaceDisabledReason?: string;
  searchContext: SearchActionContext;
  workUuid?: string;
}

/** Replaces what the search found in passages and glossary definitions. */
export const SearchReplacePanel = ({
  canReplace,
  onDefinitionsReplaced,
  onPassagesReplaced,
  replaceDisabledReason,
  searchContext,
  workUuid,
}: SearchReplacePanelProps) => {
  const client = useMemo(() => createGraphQLClient(), []);
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [replaceQuery, setReplaceQuery] = useState('');

  // Every occurrence in passage content is replaceable: the English of
  // translation passages (alignment matches) and of every other passage.
  const definitions = useDefinitionOccurrences({
    client,
    enabled: replaceOpen && canReplace && !searchContext.useRegex,
    searchText: searchContext.searchQuery,
    workUuid,
  });
  const active = useActiveOccurrence(searchContext, definitions.occurrences);
  const { replacing, failure, replaceAll, replaceActive } = useReplace({
    active,
    client,
    definitions,
    onDefinitionsReplaced,
    onPassagesReplaced,
    replaceText: replaceQuery,
    searchContext,
    workUuid,
  });
  // An alignment match can also be in the Tibetan source alone, which replace
  // doesn't touch. Say so only when that is true of every match.
  const onlyTibetan =
    active.total === 0 &&
    searchContext.passages.length === 0 &&
    searchContext.alignments.length > 0 &&
    searchContext.alignments.every(
      (alignment) =>
        !looselyMatches(
          alignment.content ?? '',
          searchContext.searchQuery,
          searchContext.useRegex,
        ),
    );
  const canRunReplace =
    canReplace &&
    !replaceDisabledReason &&
    !!searchContext.searchQuery &&
    // Without the search's answer, the occurrences are not all there.
    !searchContext.searching &&
    !searchContext.searchFailed &&
    active.total > 0 &&
    !replacing;
  const activeInDefinition = !!active.definition;
  const { move } = active;

  useEffect(() => {
    searchContext.setShouldScrollActiveOccurrence(
      replaceOpen && !activeInDefinition,
    );

    return () => {
      searchContext.setShouldScrollActiveOccurrence(false);
    };
  }, [activeInDefinition, replaceOpen, searchContext]);

  useEffect(() => {
    if (!replaceOpen || active.total === 0) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        move('previous');
      }

      if (event.key === 'ArrowDown') {
        event.preventDefault();
        move('next');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [replaceOpen, active.total, move]);

  if (!canReplace || !searchContext.searchQuery) {
    return null;
  }

  const occurrenceLabel = active.definition
    ? `the definition of ${active.definition.entry.name || active.definition.entry.uuid}`
    : searchContext.activePassageLabel || searchContext.activePassageUuid;

  return (
    <Collapsible
      open={replaceOpen}
      onOpenChange={setReplaceOpen}
      className="bg-background border rounded-lg px-4 py-3 text-foreground"
    >
      <CollapsibleTrigger asChild>
        <button
          type="button"
          className="group/collapsible flex w-full items-center justify-start gap-2 text-left text-sm font-medium cursor-pointer"
        >
          <ChevronRightIcon className="size-4 transition-transform group-data-[state=open]/collapsible:rotate-90" />
          <span>Replace</span>
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent className="pt-3">
        <div className="flex flex-col">
          <Input
            id="replace-query"
            placeholder="Replace with..."
            value={replaceQuery}
            onChange={(e) => {
              const nextValue = e.target.value;
              if (nextValue === replaceQuery) {
                return;
              }
              setReplaceQuery(nextValue);
              if (nextValue && !activeInDefinition) {
                searchContext.scrollActiveOccurrenceIntoView();
              }
            }}
          />
          <div className="flex flex-wrap items-center gap-2 text-sm text-foreground">
            <span>
              {active.total > 0 && occurrenceLabel
                ? `Occurrence ${active.index + 1} of ${active.total} in ${occurrenceLabel}`
                : searchContext.useRegex
                  ? 'No exact passage occurrences available for replacement.'
                  : 'No exact occurrences available for replacement.'}
            </span>
            {replaceDisabledReason && <span>{replaceDisabledReason}</span>}
            {!replaceDisabledReason && onlyTibetan && (
              <span>
                Every match is in the Tibetan source, which can't be replaced.
              </span>
            )}
          </div>
          {definitions.loading && (
            <div className="text-sm text-muted-foreground">
              Reading glossary definitions…
            </div>
          )}
          {definitions.failed && (
            <div role="alert" className="text-sm text-destructive">
              The glossary definitions could not be read, so only passages are
              counted and replaced.
            </div>
          )}
          {failure && (
            <div role="alert" className="text-sm text-destructive">
              {failure}
            </div>
          )}
          <div className="text-sm text-muted-foreground pb-4">
            {searchContext.useRegex
              ? 'Regex replace is applied to passages only.'
              : 'Replace is case sensitive and is applied to passages and glossary definitions. Glossary names are not replaced.'}
          </div>
          {active.definition && (
            <DefinitionOccurrencePreview occurrence={active.definition} />
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              disabled={
                !canRunReplace || !(active.definition ?? active.passage)
              }
              onClick={() => void replaceActive()}
            >
              {replacing ? 'Replacing…' : 'Replace'}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={!canRunReplace || definitions.loading}
              onClick={() => void replaceAll()}
            >
              Replace all
            </Button>
            <div className="ml-auto flex items-center gap-2">
              <Button
                size="icon"
                variant="ghost"
                className="size-8"
                disabled={active.index <= 0}
                onClick={() => move('previous')}
              >
                <ChevronRightIcon className="size-4 rotate-[-90deg]" />
                <span className="sr-only">Previous occurrence</span>
              </Button>
              <Button
                size="icon"
                variant="ghost"
                className="size-8"
                disabled={active.index >= active.total - 1}
                onClick={() => move('next')}
              >
                <ChevronDownIcon className="size-4" />
                <span className="sr-only">Next occurrence</span>
              </Button>
            </div>
          </div>
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
};
