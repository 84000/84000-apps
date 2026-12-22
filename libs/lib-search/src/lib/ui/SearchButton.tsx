'use client';

import type { PassageOccurrence } from '@eightyfourthousand/data-access';
import { getPassageOccurrences } from '@eightyfourthousand/data-access';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
  Input,
  Tabs,
  TabsContent,
} from '@eightyfourthousand/design-system';
import { Loader2Icon, SearchIcon, XIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { search } from '../data';
import type {
  AlignmentMatch,
  PassageMatch,
  ResultsEntity,
  SearchResult,
  SearchResults,
} from '../types';
import { RESULTS_ENTITIES } from '../types';
import type { RenderAlignmentEnglish } from './SearchResultCard';
import { SearchResultsList } from './SearchResultsList';
import { SearchResultTabs } from './SearchResultTab';

export type SearchPendingSelection =
  | { kind: 'index'; index: number }
  | { kind: 'cursor'; start: number; passageUuid: string };

export interface SearchActionContext {
  activeOccurrence?: PassageOccurrence;
  activeOccurrenceIndex: number;
  activePassageLabel?: string;
  activePassageUuid?: string;
  /**
   * Translation passages, with their Tibetan alignment. A match here can be in
   * the English (`content`) or only in the Tibetan (`source`); occurrences are
   * found in the English, so those are replaceable.
   */
  alignments: AlignmentMatch[];
  moveActiveOccurrence: (direction: 'next' | 'previous') => void;
  passageOccurrences: PassageOccurrence[];
  passages: PassageMatch[];
  refreshSearch: (options?: {
    nextSelection?: SearchPendingSelection | null;
  }) => Promise<void>;
  searchQuery: string;
  /** The results are not yet those of `searchQuery`, or are being refreshed. */
  searching: boolean;
  /** The last search failed, so what it would have found is unknown. */
  searchFailed: boolean;
  scrollActiveOccurrenceIntoView: () => void;
  setActiveOccurrenceIndex: (index: number) => void;
  setShouldScrollActiveOccurrence: (shouldScroll: boolean) => void;
  useRegex: boolean;
}

export interface SearchButtonProps {
  onResultSelected: (result: SearchResult) => void;
  renderActions?: (context: SearchActionContext) => ReactNode;
  /**
   * Draws a Translation Passages result's English side, for instance as the
   * reader shows it. Without it the passage's plain text is shown.
   */
  renderAlignmentEnglish?: RenderAlignmentEnglish;
  toh?: string;
  workUuid?: string;
}

const DEFAULT_RESULTS_TAB: ResultsEntity = 'alignments';

const getFirstResultsTab = (results?: SearchResults): ResultsEntity => {
  return (
    RESULTS_ENTITIES.find((tab) => (results?.[tab].length ?? 0) > 0) ??
    DEFAULT_RESULTS_TAB
  );
};

const getOccurrenceResultsTab = (
  occurrence?: PassageOccurrence,
): ResultsEntity | undefined => {
  if (!occurrence) {
    return undefined;
  }

  return occurrence.type === 'alignment' ? 'alignments' : 'passages';
};

export const SearchButton = ({
  renderActions,
  renderAlignmentEnglish,
  workUuid,
  toh,
  onResultSelected,
}: SearchButtonProps) => {
  const [open, setOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  // What the last finished search was for.
  const [searched, setSearched] = useState('');
  const [hasResults, setHasResults] = useState(false);
  const [searchFailed, setSearchFailed] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [useRegex, setUseRegex] = useState(false);
  const [results, setResults] = useState<SearchResults>();
  const [activeOccurrenceIndex, setActiveOccurrenceIndexState] = useState(0);
  const [activeResultsTab, setActiveResultsTab] =
    useState<ResultsEntity>(DEFAULT_RESULTS_TAB);
  const [shouldScrollActiveOccurrence, setShouldScrollActiveOccurrence] =
    useState(false);
  // `pendingOccurrenceSelectionRef` is a coordination channel, not rendered
  // state: handlers record which occurrence should become active, and the
  // effect below resolves it once the derived occurrence list has caught up.
  // Writing it must not trigger a render, so it cannot become state, and refs
  // cannot be written during render. Several react-hooks reports in this file
  // follow from that and are suppressed individually with a pointer here.
  // A proper rework of this state machine wants test coverage first — this
  // component currently has none.
  const pendingOccurrenceSelectionRef = useRef<SearchPendingSelection | null>(
    null,
  );
  // The search on screen, so that an answer to an earlier one is dropped.
  const currentSearchRef = useRef('');
  const currentRefreshRef = useRef<() => Promise<void>>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const passageOccurrences = useMemo(
    () =>
      getPassageOccurrences(
        [...(results?.alignments || []), ...(results?.passages || [])],
        searchQuery,
        useRegex,
      ),
    [results?.alignments, results?.passages, searchQuery, useRegex],
  );
  const activeOccurrence = passageOccurrences[activeOccurrenceIndex];
  const activeOccurrenceStart = activeOccurrence?.start ?? null;
  const activePassageUuid = activeOccurrence?.passageUuid;
  const activePassageLabel = [
    ...(results?.alignments || []),
    ...(results?.passages || []),
  ].find((passage) => passage.uuid === activePassageUuid)?.label;
  // Same order as `passageOccurrences`, so "the next passage" after a single
  // replace is the next one in the occurrence list, alignments included.
  const passageOrder = useMemo(
    () =>
      new Map(
        [...(results?.alignments || []), ...(results?.passages || [])].map(
          (passage, index) => [passage.uuid, index],
        ),
      ),
    [results?.alignments, results?.passages],
  );

  const scrollActiveOccurrenceIntoView = useCallback(() => {
    requestAnimationFrame(() => {
      document
        .querySelector<HTMLElement>('[data-search-result-active="true"]')
        ?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        });
    });
  }, []);

  const searchKey = JSON.stringify([workUuid, toh, useRegex, searchQuery]);
  const refreshSearch = useCallback(
    async (options: { nextSelection?: SearchPendingSelection | null } = {}) => {
      if (currentSearchRef.current !== searchKey) {
        // Asked for by a replace that the user has typed past: what it changed
        // may be in the results of the search on screen.
        return currentRefreshRef.current?.();
      }
      if (!searchQuery || !workUuid || !toh) {
        setResults(undefined);
        setHasResults(false);
        setSearchFailed(false);
        setSearched(searchKey);
        setSearching(false);
        return;
      }

      setSearching(true);
      let nextResults: SearchResults | undefined;
      try {
        // A failed query resolves to undefined; a failed Server Action rejects.
        nextResults = await search({
          text: searchQuery,
          uuid: workUuid,
          toh,
          useRegex,
        });
      } catch (error) {
        console.error('Search failed:', error);
      }
      if (currentSearchRef.current !== searchKey) return;
      setSearchFailed(!nextResults);
      setHasResults(
        !!nextResults &&
          (nextResults.passages.length > 0 ||
            nextResults.alignments.length > 0 ||
            nextResults.bibliographies.length > 0 ||
            nextResults.glossaries.length > 0),
      );
      setResults(nextResults);
      setSearched(searchKey);

      if ('nextSelection' in options) {
        pendingOccurrenceSelectionRef.current = options.nextSelection ?? null;
      }

      setSearching(false);
    },
    [searchKey, searchQuery, toh, useRegex, workUuid],
  );

  // Before the effect that searches, which reads them.
  useEffect(() => {
    currentSearchRef.current = searchKey;
    currentRefreshRef.current = refreshSearch;
  }, [refreshSearch, searchKey]);

  const setActiveOccurrenceIndex = useCallback(
    (nextIndex: number) => {
      pendingOccurrenceSelectionRef.current = null;
      setActiveOccurrenceIndexState(
        Math.max(
          0,
          Math.min(nextIndex, Math.max(passageOccurrences.length - 1, 0)),
        ),
      );
    },
    [passageOccurrences.length],
  );

  const moveActiveOccurrence = useCallback(
    (direction: 'next' | 'previous') => {
      if (passageOccurrences.length === 0) {
        return;
      }

      pendingOccurrenceSelectionRef.current = null;
      setActiveOccurrenceIndexState((current) => {
        if (direction === 'previous') {
          return Math.max(current - 1, 0);
        }

        return Math.min(current + 1, passageOccurrences.length - 1);
      });
    },
    [passageOccurrences.length],
  );

  useEffect(() => {
    const debounce = setTimeout(() => {
      void refreshSearch();
    }, 300);

    return () => clearTimeout(debounce);
  }, [refreshSearch]);

  // Clear the dialog's search state whenever it opens or closes.
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    setResults(undefined);
    setSearchFailed(false);
    setSearchQuery('');
    setUseRegex(false);
    setActiveOccurrenceIndexState(0);
    setShouldScrollActiveOccurrence(false);
  }

  // The ref half of that reset, which cannot happen during render.
  useEffect(() => {
    pendingOccurrenceSelectionRef.current = null;
  }, [open]);

  // Keep the visible tab on something that actually has results.
  const [prevResults, setPrevResults] = useState(results);
  if (results !== prevResults) {
    setPrevResults(results);
    if (!results) {
      setActiveResultsTab(DEFAULT_RESULTS_TAB);
    } else {
      setActiveResultsTab((currentTab) =>
        results[currentTab].length > 0
          ? currentTab
          : getFirstResultsTab(results),
      );
    }
  }

  // Resolves the pending selection recorded by the handlers above against the
  // freshly derived occurrence list. Both the read and the clear of
  // `pendingOccurrenceSelectionRef` have to happen here, so this cannot move
  // into render. See the note at the ref declaration.
  useEffect(() => {
    if (passageOccurrences.length === 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- resolves a ref-held pending selection
      setActiveOccurrenceIndexState(0);
      pendingOccurrenceSelectionRef.current = null;
      return;
    }

    const pendingSelection = pendingOccurrenceSelectionRef.current;
    if (pendingSelection) {
      if (pendingSelection.kind === 'index') {
        setActiveOccurrenceIndexState(
          Math.min(pendingSelection.index, passageOccurrences.length - 1),
        );
        pendingOccurrenceSelectionRef.current = null;
        return;
      }

      const nextIndex = passageOccurrences.findIndex((occurrence) => {
        if (
          pendingSelection.kind === 'cursor' &&
          occurrence.passageUuid === pendingSelection.passageUuid &&
          occurrence.start >= pendingSelection.start
        ) {
          return true;
        }

        return false;
      });

      if (nextIndex >= 0) {
        setActiveOccurrenceIndexState(nextIndex);
        pendingOccurrenceSelectionRef.current = null;
        return;
      }

      const currentPassageOrder =
        pendingSelection.kind === 'cursor'
          ? passageOrder.get(pendingSelection.passageUuid)
          : undefined;
      const nextPassageIndex =
        pendingSelection.kind === 'cursor' && currentPassageOrder != null
          ? passageOccurrences.findIndex((occurrence) => {
              const occurrenceOrder = passageOrder.get(occurrence.passageUuid);
              return (
                occurrenceOrder != null && occurrenceOrder > currentPassageOrder
              );
            })
          : -1;

      setActiveOccurrenceIndexState(
        nextPassageIndex >= 0 ? nextPassageIndex : 0,
      );
      pendingOccurrenceSelectionRef.current = null;
      return;
    }

    setActiveOccurrenceIndexState((current) =>
      Math.min(current, passageOccurrences.length - 1),
    );
  }, [passageOccurrences, passageOrder]);

  useEffect(() => {
    if (!shouldScrollActiveOccurrence || !activeOccurrence || !results) {
      return;
    }

    const occurrenceTab = getOccurrenceResultsTab(activeOccurrence);
    if (occurrenceTab && results[occurrenceTab].length > 0) {
      // Must stay an effect: the scroll effect below depends on
      // `activeResultsTab`, so it has to observe this switch before scrolling.
      // Moving it into render would reorder the two.
      // eslint-disable-next-line react-hooks/set-state-in-effect -- ordered before the scroll effect below
      setActiveResultsTab(occurrenceTab);
    }
  }, [activeOccurrence, results, shouldScrollActiveOccurrence]);

  useEffect(() => {
    if (
      !shouldScrollActiveOccurrence ||
      !activePassageUuid ||
      activeOccurrenceStart == null
    ) {
      return;
    }

    scrollActiveOccurrenceIntoView();
  }, [
    activeOccurrenceStart,
    activeResultsTab,
    activePassageUuid,
    scrollActiveOccurrenceIntoView,
    shouldScrollActiveOccurrence,
  ]);

  const onCardClick = (result: SearchResult) => {
    setOpen(false);
    onResultSelected(result);
  };

  const actionContext = useMemo<SearchActionContext>(
    () => ({
      activeOccurrence,
      activeOccurrenceIndex,
      activePassageLabel,
      activePassageUuid,
      alignments: results?.alignments || [],
      moveActiveOccurrence,
      passageOccurrences,
      passages: results?.passages || [],
      refreshSearch,
      searchQuery,
      searching: searching || searched !== searchKey,
      searchFailed,
      scrollActiveOccurrenceIntoView,
      setActiveOccurrenceIndex,
      setShouldScrollActiveOccurrence,
      useRegex,
    }),
    [
      activeOccurrence,
      activeOccurrenceIndex,
      activePassageLabel,
      activePassageUuid,
      moveActiveOccurrence,
      passageOccurrences,
      refreshSearch,
      results?.alignments,
      results?.passages,
      scrollActiveOccurrenceIntoView,
      searchFailed,
      searchKey,
      searchQuery,
      searched,
      searching,
      setActiveOccurrenceIndex,
      useRegex,
    ],
  );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="bg-background my-auto [&_svg]:size-5 md:[&_svg]:size-6 size-6 [&_svg]:stroke-1 hover:bg-muted cursor-pointer text-base text-accent hover:text-accent/80"
        >
          <SearchIcon />
        </Button>
      </DialogTrigger>
      <DialogContent
        showCloseButton={false}
        className="bg-transparent mt-4 max-w-4xl shadow-none border-0 text-secondary"
      >
        <DialogTitle className="hidden">Search</DialogTitle>
        <DialogDescription className="hidden">
          Search this translation
        </DialogDescription>
        <div className="flex flex-col justify-start gap-2 h-[calc(100dvh-5rem)]">
          <div className="w-full flex flex-col gap-2 text-foreground shrink-0">
            <div className="flex justify-end">
              <Button
                className="text-secondary-foreground -me-3"
                variant="ghost"
                size="icon"
                onClick={() => setOpen(false)}
              >
                <XIcon className="size-3 my-auto" />
              </Button>
            </div>
            <div className="relative flex items-center">
              <Input
                autoFocus
                ref={searchInputRef}
                placeholder="Type to search..."
                value={searchQuery}
                className="w-full text-foreground px-4 py-6 pr-16"
                onChange={(e) => {
                  const nextValue = e.target.value;
                  if (nextValue === searchQuery) {
                    return;
                  }
                  setActiveOccurrenceIndexState(0);
                  pendingOccurrenceSelectionRef.current = null;
                  setSearchQuery(nextValue);
                }}
              />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                title={useRegex ? 'Regex mode on' : 'Regex mode off'}
                className={`absolute right-2 font-mono text-xs px-2 h-7 ${useRegex ? 'bg-accent text-accent-foreground hover:bg-accent/80' : 'text-muted-foreground'}`}
                onClick={() => {
                  setUseRegex((prev) => !prev);
                  setActiveOccurrenceIndexState(0);
                  pendingOccurrenceSelectionRef.current = null;
                  searchInputRef.current?.focus();
                }}
              >
                .*
              </Button>
            </div>
            {/* `actionContext` bundles handlers that close over
                `pendingOccurrenceSelectionRef`. They only touch it when
                invoked from an event, never during this render. */}
            {/* eslint-disable-next-line react-hooks/refs -- handlers read the ref only when invoked */}
            {searchQuery && renderActions?.(actionContext)}
          </div>
          {searchQuery && (
            <>
              <div className="flex flex-col gap-3 text-sm text-secondary-foreground">
                <div>
                  Showing results for "<strong>{searchQuery}</strong>"
                  {searching && (
                    <Loader2Icon className="size-4 ml-2 animate-spin inline-block" />
                  )}
                </div>
              </div>
              {results && hasResults ? (
                <Tabs
                  value={activeResultsTab}
                  onValueChange={(tab) => {
                    setActiveResultsTab(tab as ResultsEntity);
                  }}
                  className="flex flex-col grow min-h-0 pt-2"
                >
                  <SearchResultTabs results={results} />
                  {RESULTS_ENTITIES.map(
                    (tab) =>
                      results[tab].length > 0 && (
                        <TabsContent
                          key={tab}
                          className="grow min-h-0"
                          value={tab}
                        >
                          {tab === 'glossaries' && results.glossaryTotal && (
                            <div className="pb-2 text-sm text-foreground/60">
                              Showing the first {results.glossaries.length} of{' '}
                              {results.glossaryTotal} entries, those matched by
                              name first. Refine the search to see the rest.
                            </div>
                          )}
                          <SearchResultsList
                            activeOccurrenceStart={
                              activeOccurrenceStart != null &&
                              shouldScrollActiveOccurrence
                                ? activeOccurrenceStart
                                : undefined
                            }
                            activePassageUuid={activePassageUuid}
                            query={searchQuery}
                            renderAlignmentEnglish={renderAlignmentEnglish}
                            results={results[tab]}
                            useRegex={useRegex}
                            onCardClick={onCardClick}
                          />
                        </TabsContent>
                      ),
                  )}
                </Tabs>
              ) : searching ? null : searchFailed ? (
                <div role="alert" className="mt-4 text-destructive">
                  Search failed. Please try again.
                </div>
              ) : (
                <div className="mt-4 text-secondary-foreground">
                  No results found.
                </div>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};
