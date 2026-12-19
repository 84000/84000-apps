'use client';

import {
  BIBLIOGRAPHY_COMMENTS_TYPE,
  createComment,
  createGraphQLClient,
  deleteComment,
  deleteCommentAnchor,
  getBibliographyComments,
  getCommentThread,
  getGlossaryComments,
  getPassageComments,
  getWorkComments,
  getWorkCommentThreads,
  GLOSSARY_COMMENTS_TYPE,
  replyToComment,
  resolveComment,
  setCommentTags,
  updateComment,
  WORK_COMMENTS_TYPE,
  type PassageComments,
  type WorkCommentThreadEntry,
} from '@eightyfourthousand/client-graphql';
import {
  createBrowserClient,
  COMMENT_TAG_SUGGESTIONS,
  getSession,
  normalizeCommentTag,
  type CommentThread,
} from '@eightyfourthousand/data-access';
import { Button, toast } from '@eightyfourthousand/design-system';
import type { Editor } from '@tiptap/core';
import { MessageSquarePlusIcon, TriangleAlertIcon } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getEditorForElement } from '../../editor/util';
import { useEditorState } from '../../editor/EditorProvider';
import { useNavigation } from '../NavigationProvider';
import { locationForPassageType } from '../types';
import { CommentComposer } from './CommentComposer';
import { CommentThreadCard, type CommentActions } from './CommentThreadCard';
import { orderThreads, type PanelThread } from './order-threads';
import { anchorSelector, attributeValue } from './selectors';
import { useCommentAnchorStyles } from './useCommentAnchorStyles';
import { usePendingDelete } from './usePendingDelete';
import { COMMENT_TAG_PARAM } from './tags';
import { CommentFilter, type TagFilter } from './CommentFilter';

/** How many passages one comments read covers. */
const PASSAGES_PER_READ = 100;

/** The user's tag filter: only threads carrying the tag, or all but those. */

const initialFilter = (): TagFilter | undefined => {
  if (typeof window === 'undefined') return undefined;
  const tag = normalizeCommentTag(
    new URLSearchParams(window.location.search).get(COMMENT_TAG_PARAM) ?? '',
  );
  return tag ? { tag, mode: 'only' } : undefined;
};

/** Whether the filter lists a thread, judged by every tag in it. */
/** The reads the panel waits on before judging that cards are missing. */
type Read = 'threads' | 'passages' | 'bibliography' | 'glossary' | 'work';

const passes = (filter: TagFilter | undefined, tags: readonly string[] = []) =>
  !filter ||
  (filter.mode === 'only'
    ? tags.includes(filter.tag)
    : !tags.includes(filter.tag));

/** What the panel says when it lists nothing; `open` when resolved ones exist. */
const emptyMessage = (filter: TagFilter | undefined, open: boolean) => {
  const comments = open ? 'open comments' : 'comments';
  return !filter
    ? `No ${comments} in this work.`
    : filter.mode === 'only'
      ? `No ${comments} tagged “${filter.tag}” in this work.`
      : `No ${comments} without “${filter.tag}” in this work.`;
};

/** How a thread's heading names where it sits. */
const placeLabel = (label?: string, type?: string) => {
  if (type === BIBLIOGRAPHY_COMMENTS_TYPE) {
    return `Bibliography${label ? ` ${label}` : ''}`;
  }
  if (type === GLOSSARY_COMMENTS_TYPE) {
    return `Glossary${label ? ` ${label}` : ''}`;
  }
  return label;
};

/**
 * Every comment thread in the work, in text order, narrowed only by the tag
 * filter the user applies.
 *
 * Editor-only. Comments are draft-only working material and never reach a
 * published version, so a reader has nothing to read here.
 */
export const CommentsPanel = ({ workUuid }: { workUuid: string }) => {
  const {
    commentsRevision,
    focusedComment,
    requestEditorFor,
    setFocusedComment,
    updatePanel,
  } = useNavigation();
  const { removeCommentAnchors, readOnly = false } = useEditorState();
  const [passages, setPassages] = useState<PassageComments[]>([]);
  const [bibliography, setBibliography] = useState<PassageComments[]>([]);
  const [glossary, setGlossary] = useState<PassageComments[]>([]);
  const [workComments, setWorkComments] = useState<PassageComments[]>([]);
  const [composing, setComposing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [showResolved, setShowResolved] = useState(false);
  const [filter, setFilter] = useState(initialFilter);
  const [threads, setThreads] = useState<WorkCommentThreadEntry[]>();
  const [failed, setFailed] = useState(false);
  /** The revision each read last answered, so stale results never count. */
  const [answered, setAnswered] = useState<Partial<Record<Read, string>>>({});
  const [notice, setNotice] = usePendingDelete(workUuid);
  /** Each read passage's or glossary entry's type: the tab it opens in. */
  const passageTypeRef = useRef(new Map<string, string>());
  const [currentUserId, setCurrentUserId] = useState<string>();
  const [hovered, setHovered] = useState<string>();
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    (async () => {
      const session = await getSession({ client: createBrowserClient() });
      setCurrentUserId(session?.user?.id);
    })();
  }, []);

  const client = useMemo(() => createGraphQLClient(), []);
  const [readCount, setReadCount] = useState(0);

  /** Re-reads the panel. Every write goes through it, so a change shows at once. */
  const reload = useCallback(() => setReadCount((count) => count + 1), []);
  const revision = `${readCount}:${commentsRevision}`;
  const answer = useCallback(
    (read: Read, at: string) =>
      setAnswered((before) => ({ ...before, [read]: at })),
    [],
  );

  useEffect(() => {
    let current = true;

    (async () => {
      const read = await getWorkCommentThreads({ client, workUuid });
      if (!current) return;
      setFailed(!read);
      answer('threads', revision);
      if (read) setThreads(read);
      else setLoading(false);
    })();

    return () => {
      current = false;
    };
  }, [client, workUuid, revision, answer]);

  // Every passage holding a thread. Keyed by content, so a re-read that finds
  // the same passages does not read their comments twice.
  const readKey = useMemo(
    () =>
      threads &&
      [...new Set(threads.flatMap(({ passageUuids }) => passageUuids))]
        .sort()
        .join(','),
    [threads],
  );
  const readUuids = useMemo(
    () =>
      readKey === undefined ? undefined : readKey.split(',').filter(Boolean),
    [readKey],
  );

  useEffect(() => {
    if (!readUuids) return;

    // Scrolling changes the passage set while a read is in flight, and the
    // responses need not come back in order.
    let current = true;

    (async () => {
      const chunks: string[][] = [];
      for (let i = 0; i < readUuids.length; i += PASSAGES_PER_READ) {
        chunks.push(readUuids.slice(i, i + PASSAGES_PER_READ));
      }

      const reads = await Promise.all(
        chunks.map((uuids) =>
          getPassageComments({ client, workUuid, passageUuids: uuids }),
        ),
      );
      if (!current) return;
      setPassages(reads.flat());
      answer('passages', `${revision}|${readKey}`);
      setLoading(false);
    })();

    return () => {
      current = false;
    };
  }, [client, workUuid, readUuids, readKey, revision, answer]);

  // Every bibliography thread, whatever is in view or filtered by: the
  // bibliography is short, and on a phone it never shares the screen with this
  // panel.
  useEffect(() => {
    let current = true;

    (async () => {
      const read = await getBibliographyComments({ client, workUuid });
      if (!current) return;
      setBibliography(read);
      answer('bibliography', revision);
    })();

    return () => {
      current = false;
    };
  }, [client, workUuid, revision, answer]);

  // Every glossary entry thread, whatever is in view: few entries carry one.
  useEffect(() => {
    let current = true;

    (async () => {
      const read = await getGlossaryComments({ client, workUuid });
      if (!current) return;
      setGlossary(read);
      answer('glossary', revision);
    })();

    return () => {
      current = false;
    };
  }, [client, workUuid, revision, answer]);

  // Work-level unanchored threads started directly from the Comments panel.
  useEffect(() => {
    let current = true;

    (async () => {
      const read = await getWorkComments({ client, workUuid });
      if (!current) return;
      setWorkComments(read);
      answer('work', revision);
    })();

    return () => {
      current = false;
    };
  }, [client, workUuid, revision, answer]);

  const tagsByThread = useMemo(
    () => new Map(threads?.map(({ threadUuid, tags }) => [threadUuid, tags])),
    [threads],
  );

  const all = useMemo(() => {
    const ordered = orderThreads(passages, [
      ...bibliography,
      ...glossary,
      ...workComments,
    ]);

    if (typeof document === 'undefined') {
      return ordered;
    }

    // A thread the server places nowhere but the text still marks is anchored.
    // The mark goes on as soon as the thread is created and only reaches the
    // server with the next passage save, and telling an author their new
    // comment is attached to nothing would be a lie the text contradicts.
    const pending = ordered.unanchored.filter(({ thread }) =>
      document.querySelector(anchorSelector(thread.uuid)),
    );

    if (pending.length === 0) {
      return ordered;
    }

    const pendingUuids = new Set(pending.map(({ thread }) => thread.uuid));

    return {
      anchored: [...ordered.anchored, ...pending],
      unanchored: ordered.unanchored.filter(
        ({ thread }) => !pendingUuids.has(thread.uuid),
      ),
    };
  }, [passages, bibliography, glossary, workComments]);

  // A thread the panel has been pointed at stays listed whatever the filter
  // says, as a mark click on a filtered-out thread should still show it.
  const { anchored, unanchored } = useMemo(() => {
    if (!filter) return all;
    const listed = ({ thread }: PanelThread) =>
      thread.uuid === focusedComment ||
      passes(filter, tagsByThread.get(thread.uuid));
    return {
      anchored: all.anchored.filter(listed),
      unanchored: all.unanchored.filter(listed),
    };
  }, [all, filter, tagsByThread, focusedComment]);

  /** The work's threads the filter lists, open and resolved. */
  const summary = useMemo(() => {
    if (!threads) return undefined;
    const matching = threads.filter(({ tags }) => passes(filter, tags));
    const resolved = matching.filter(({ resolvedAt }) => resolvedAt).length;
    return { open: matching.length - resolved, resolved };
  }, [threads, filter]);

  // A thread the panel has been pointed at stays listed whatever the filter
  // says — a deep link to a resolved thread should not open an empty panel.
  const visible = useCallback(
    (threads: PanelThread[]) =>
      showResolved
        ? threads
        : threads.filter(
            ({ thread }) =>
              !thread.resolvedAt || thread.uuid === focusedComment,
          ),
    [showResolved, focusedComment],
  );

  const anchoredVisible = useMemo(() => visible(anchored), [visible, anchored]);
  const unanchoredVisible = useMemo(
    () => visible(unanchored),
    [visible, unanchored],
  );

  const listedUuids = useMemo(
    () =>
      new Set(
        [...anchoredVisible, ...unanchoredVisible].map(
          ({ thread }) => thread.uuid,
        ),
      ),
    [anchoredVisible, unanchoredVisible],
  );

  // A resolved thread the panel is not listing, whether hidden as resolved or
  // by the filter, leaves no mark on the text either, so the marking in the
  // text and the list in the panel say the same thing.
  const suppressed = useMemo(
    () =>
      [...all.anchored, ...all.unanchored]
        .filter(
          ({ thread }) => thread.resolvedAt && !listedUuids.has(thread.uuid),
        )
        .map(({ thread }) => thread.uuid),
    [all, listedUuids],
  );

  /** How many cards the work-wide read says the panel should be listing. */
  const expected =
    summary && summary.open + (showResolved ? summary.resolved : 0);
  const settled =
    answered.threads === revision &&
    answered.passages === `${revision}|${readKey}` &&
    answered.bibliography === revision &&
    answered.glossary === revision &&
    answered.work === revision;
  // Every read for the current revision has answered, yet a thread the
  // work-wide read says should be listed has no card: some read failed.
  const cardsMissing = useMemo(() => {
    if (!settled || !threads) return false;
    const cards = new Set(
      [...all.anchored, ...all.unanchored].map(({ thread }) => thread.uuid),
    );
    // A focused thread is listed whatever the filters say, so it counts too.
    return threads.some(
      ({ threadUuid, tags, resolvedAt }) =>
        (threadUuid === focusedComment ||
          (passes(filter, tags) && (showResolved || !resolvedAt))) &&
        !cards.has(threadUuid),
    );
  }, [settled, threads, all, filter, showResolved, focusedComment]);

  const hasCard = useCallback(
    (uuid: string) =>
      [...all.anchored, ...all.unanchored].some(
        ({ thread }) => thread.uuid === uuid,
      ),
    [all],
  );

  // Back from the passage a blocked delete opened (on a phone, that closed
  // the panel): point at the thread again so its card is in view.
  useEffect(() => {
    // A thread the reader opened the panel on wins.
    if (notice && !focusedComment) setFocusedComment(notice);
    // Only on mount: later focus changes are the reader's own.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Hover wins over selection: it is the more recent intent, and it returns to
  // the selected thread on leave.
  useCommentAnchorStyles({
    // A hovered card the list has since dropped no longer speaks for its mark.
    highlighted: hovered && listedUuids.has(hovered) ? hovered : focusedComment,
    suppressed,
  });

  // A mark click sets the focused thread; the panel answers by bringing its
  // card into view. Asserted on the card, not on the URL, since the panel hash
  // is consumed by whatever reveals the target.
  useEffect(() => {
    if (!focusedComment) return;
    listRef.current
      ?.querySelector(
        `[data-comment-thread="${attributeValue(focusedComment)}"]`,
      )
      ?.scrollIntoView({ block: 'center' });
  }, [focusedComment, anchored, unanchored]);

  /**
   * Takes every anchor of a thread off the text.
   *
   * An anchor may sit on a static row with no editor mounted over it, so the
   * host is asked for one; `unsetComment` then clears every anchor in that
   * document at once.
   */
  const unsetAnchors = useCallback(
    async (commentUuid: string): Promise<string[]> => {
      // The stack's passages outside the window hold anchors too, and those
      // not loaded at all are loaded first. Where the marks are comes from
      // the work-wide read, which counts passage marks only: a card knows
      // just the passages that loaded, and may carry bibliography marks.
      const place = threads?.find(
        ({ threadUuid }) => threadUuid === commentUuid,
      );
      // A thread the work-wide read has not reported yet falls back on its
      // card's passage marks.
      const card = all.anchored.find(
        ({ thread }) => thread.uuid === commentUuid,
      );
      const marked = [
        ...new Set(card?.anchors.map(({ passageUuid }) => passageUuid)),
      ];
      const onCard =
        card &&
        card.passageType !== BIBLIOGRAPHY_COMMENTS_TYPE &&
        card.passageType !== GLOSSARY_COMMENTS_TYPE
          ? marked
          : [];
      // A glossary entry's marks sit in its definition, which the work-wide
      // read does not see, so its card says which entry to load.
      const entries =
        card?.passageType === GLOSSARY_COMMENTS_TYPE ? marked : [];
      const unreachable = await removeCommentAnchors(
        commentUuid,
        place ? (place.anchored ? place.passageUuids : []) : onCard,
        entries,
      );
      if (unreachable.length) return unreachable;
      const anchors = [
        ...document.querySelectorAll<HTMLElement>(anchorSelector(commentUuid)),
      ];
      const editors = new Set<Editor>();

      for (const anchor of anchors) {
        const editor =
          getEditorForElement(anchor) ?? (await requestEditorFor?.(anchor));
        if (editor) {
          editors.add(editor);
        }
      }

      editors.forEach((editor) =>
        editor.commands.unsetComment({ comment: commentUuid }),
      );
      return [];
    },
    [requestEditorFor, removeCommentAnchors, threads, all],
  );

  const fail = useCallback(
    (message: string) =>
      toast(message, {
        icon: <TriangleAlertIcon className="size-4 text-warning" />,
      }),
    [],
  );

  const createUnanchored = useCallback(
    async (content: string) => {
      let result;
      try {
        result = await createComment({
          client,
          entityUuid: workUuid,
          entityType: 'work',
          content,
        });
      } catch (error) {
        console.error('Error creating comment:', error);
        result = undefined;
      }

      if (!result?.success || !result.comment) {
        fail(
          result?.error ?? 'Could not start the comment. Nothing was changed.',
        );
        return;
      }

      setComposing(false);
      setFocusedComment(result.comment.uuid);
      reload();
    },
    [client, workUuid, fail, setFocusedComment, reload],
  );

  const actions: CommentActions = useMemo(
    () => ({
      reply: async (parentUuid, content) => {
        let result;
        try {
          result = await replyToComment({ client, parentUuid, content });
        } catch (error) {
          console.error('Error replying to comment:', error);
          fail('Could not post reply.');
          return;
        }
        if (result && !result.success) {
          fail(result.error ?? 'Could not post reply.');
          return;
        }
        reload();
      },
      edit: async (uuid, content) => {
        let result;
        try {
          result = await updateComment({ client, uuid, content });
        } catch (error) {
          console.error('Error updating comment:', error);
          fail('Could not update comment.');
          return;
        }
        if (result && !result.success) {
          fail(result.error ?? 'Could not update comment.');
          return;
        }
        reload();
      },
      remove: async (uuid) => {
        if (readOnly) {
          // Read-only mode has no passage save: delete every raw passage anchor
          // directly on the server first, then strip marks remotely from held
          // documents before deleting the thread.
          if (!threads) {
            fail('Comments are still loading. Try again.');
            return;
          }
          const hasNonPassageAnchors = [...bibliography, ...glossary].some(
            (entry) =>
              entry.anchored.some(
                ({ thread, anchors }) =>
                  thread.uuid === uuid && anchors.length > 0,
              ),
          );
          if (hasNonPassageAnchors) {
            fail(
              'Switch out of read-only mode to delete a comment anchored in the bibliography or glossary.',
            );
            return;
          }
          const rawAnchorUuids = [
            ...new Set(
              passages.flatMap((passage) =>
                passage.anchored
                  .filter(({ thread }) => thread.uuid === uuid)
                  .flatMap(({ anchors }) => anchors.map((anchor) => anchor.uuid)),
              ),
            ),
          ];
          const place = threads.find(({ threadUuid }) => threadUuid === uuid);
          if (place?.anchored && rawAnchorUuids.length === 0) {
            fail(
              'Could not find this comment’s anchors. Reload and try again.',
            );
            return;
          }
          let deletedAnchors = 0;
          for (const anchorUuid of rawAnchorUuids) {
            let removed;
            try {
              removed = await deleteCommentAnchor({
                client,
                uuid: anchorUuid,
              });
            } catch (error) {
              console.error('Error removing comment anchor:', error);
              removed = undefined;
            }
            if (!removed?.success) {
              fail(removed?.error ?? 'Could not remove comment anchor.');
              if (deletedAnchors > 0) reload();
              return;
            }
            deletedAnchors++;
          }
          if (rawAnchorUuids.length > 0) {
            await removeCommentAnchors(uuid, [], [], 'adjustment');
          }
          let result;
          try {
            result = await deleteComment({ client, uuid });
          } catch (error) {
            console.error('Error deleting comment:', error);
            result = undefined;
          }
          if (!result?.success) {
            fail(result?.error ?? 'Could not delete comment.');
            if (deletedAnchors > 0) reload();
            return;
          }
          if (uuid === notice) setNotice(undefined);
          reload();
          return;
        }

        // Anchors first: once the thread is gone a surviving mark names
        // nothing, and no read returns the thread that would prompt a cleanup.
        // Failing the other way round only leaves the thread unanchored, which
        // the panel already shows.
        const [unreachable] = await unsetAnchors(uuid);
        if (unreachable) {
          // A mark sits where the editor cannot reach yet. Going there loads
          // it, and a second delete then succeeds.
          setNotice(uuid);
          setFocusedComment(uuid);
          const { panel, tab } = locationForPassageType(
            passageTypeRef.current.get(unreachable),
          );
          updatePanel({
            name: panel,
            state: { open: true, tab, hash: unreachable },
          });
          return;
        }
        let result;
        try {
          result = await deleteComment({ client, uuid });
        } catch (error) {
          console.error('Error deleting comment:', error);
          result = undefined;
        }
        if (!result?.success) {
          fail(result?.error ?? 'Could not delete comment.');
          return;
        }
        // Only this thread's own delete settles its notice.
        if (uuid === notice) setNotice(undefined);
        reload();
      },
      resolve: async (uuid, resolved) => {
        let result;
        try {
          result = await resolveComment({ client, uuid, resolved });
        } catch (error) {
          console.error('Error resolving comment:', error);
          fail('Could not update comment status.');
          return;
        }
        if (result && !result.success) {
          fail(result.error ?? 'Could not update comment status.');
          return;
        }
        reload();
      },
      setTags: async (uuid, tags) => {
        let result;
        try {
          result = await setCommentTags({ client, uuid, tags });
        } catch (error) {
          console.error('Error setting comment tags:', error);
          fail('Could not update comment tags.');
          return;
        }
        if (result && !result.success) {
          fail(result.error ?? 'Could not update comment tags.');
          return;
        }
        reload();
      },
      expand: async (uuid) => {
        const branch = await getCommentThread({ client, uuid, depth: 10 });
        if (!branch) return;
        setPassages((prev) => prev.map((p) => graftBranch(p, branch)));
        setBibliography((prev) => prev.map((p) => graftBranch(p, branch)));
        setGlossary((prev) => prev.map((p) => graftBranch(p, branch)));
        setWorkComments((prev) => prev.map((p) => graftBranch(p, branch)));
      },
    }),
    [
      client,
      reload,
      fail,
      readOnly,
      passages,
      bibliography,
      glossary,
      threads,
      removeCommentAnchors,
      unsetAnchors,
      setFocusedComment,
      updatePanel,
      notice,
      setNotice,
    ],
  );

  const select = useCallback(
    (uuid: string) => {
      setFocusedComment(uuid);

      // The first anchor by document position wins. A thread may be anchored in
      // several places, and the earliest is where the discussion started.
      const entry = anchored.find(({ thread }) => thread.uuid === uuid);
      // A thread started on a glossary entry as a whole has no anchor, so the
      // entry is where it sits.
      const hash =
        entry?.anchors[0]?.passageUuid ??
        (entry?.passageType === GLOSSARY_COMMENTS_TYPE
          ? entry.passageUuid
          : undefined);
      if (!hash) return;

      // Navigate rather than scroll. The passage may be in a tab that is not
      // showing — the front matter while the translation is open — and the
      // panels are React state, so a hash the provider does not know about
      // reveals nothing. `locationForPassageType` is the same map the xmlId
      // deep link uses to place a passage; this is a passage, not the comments
      // tab, so it is the right question to ask it.
      const { panel, tab } = locationForPassageType(entry?.passageType);
      updatePanel({
        name: panel,
        state: { open: true, tab, hash },
      });
    },
    [anchored, setFocusedComment, updatePanel],
  );
  useEffect(() => {
    passageTypeRef.current = new Map(
      [...passages, ...glossary].map(({ passageUuid, type }) => [
        passageUuid,
        type,
      ]),
    );
  }, [passages, glossary]);

  const filterSuggestions = [
    ...new Set([
      ...COMMENT_TAG_SUGGESTIONS,
      ...(threads ?? []).flatMap(({ tags }) => tags).sort(),
    ]),
  ];

  return (
    <div ref={listRef} className="pb-8">
      <div className="sticky top-0 z-10 mb-2 flex min-h-7 flex-wrap items-center justify-end gap-1 bg-surface py-1">
        {summary && summary.open + summary.resolved > 0 && (
          <p
            data-comment-summary
            className="me-auto text-[11px] text-muted-foreground"
          >
            {summary.open} open
            {summary.resolved > 0 && ` · ${summary.resolved} resolved`}
          </p>
        )}
        {!!summary?.resolved && (
          <Button
            size="xs"
            variant="ghost"
            className="text-[11px] text-muted-foreground"
            onClick={() => setShowResolved((shown) => !shown)}
          >
            {showResolved
              ? 'Hide resolved'
              : `Show ${summary.resolved} resolved`}
          </Button>
        )}
        <Button
          size="xs"
          variant="ghost"
          className="text-[11px] text-muted-foreground"
          onClick={() => setComposing((open) => !open)}
        >
          <MessageSquarePlusIcon className="size-3.5 me-1" />
          New comment
        </Button>
        <CommentFilter
          filter={filter}
          suggestions={filterSuggestions}
          onChange={setFilter}
        />
      </div>

      {composing && (
        <div className="mb-3 rounded-md border border-border bg-background p-2">
          <CommentComposer
            placeholder="Add a comment…"
            submitLabel="Comment"
            autoFocus
            onSubmit={createUnanchored}
            onCancel={() => setComposing(false)}
          />
        </div>
      )}

      {loading && !failed && (
        <p className="text-xs text-muted-foreground py-4">Loading comments…</p>
      )}

      {!failed && cardsMissing && (
        <p className="text-xs text-destructive py-4">
          Could not load some of these comments. Reload to try again.
        </p>
      )}

      {notice && hasCard(notice) && (
        <p
          role="status"
          className="my-2 border-s-2 border-primary ps-2 text-xs text-foreground"
        >
          Opened this comment’s passage so its mark can be removed. Delete it
          again to finish.
        </p>
      )}

      {failed && (
        <p className="text-xs text-destructive py-4">
          Could not load this work’s comments. Reload to try again.
        </p>
      )}

      {/* Judged by the work-wide read, not the cards: a card read that failed
          or is still running must not pass for an empty work. */}
      {!failed && expected === 0 && listedUuids.size === 0 && (
        <p className="text-xs text-muted-foreground py-4">
          {emptyMessage(filter, !!summary?.resolved)}
        </p>
      )}

      <div className="flex flex-col gap-2">
        {anchoredVisible.map(
          ({ thread, anchors, passageLabel, passageType }) => (
            <div key={thread.uuid}>
              {placeLabel(passageLabel, passageType) && (
                <p className="text-[11px] text-muted-foreground mb-0.5">
                  {placeLabel(passageLabel, passageType)}
                </p>
              )}
              <CommentThreadCard
                thread={thread}
                currentUserId={currentUserId}
                selected={focusedComment === thread.uuid}
                anchorCount={anchors.length}
                actions={actions}
                onHover={setHovered}
                onSelect={select}
              />
            </div>
          ),
        )}
      </div>

      {unanchoredVisible.length > 0 && (
        <div className="mt-4">
          {/* Kept visible rather than dropped. An anchor can vanish from a
              client serialization gap as easily as from a deliberate unmark, so
              a hidden thread would be indistinguishable from data loss. */}
          <p className="text-[11px] text-muted-foreground mb-1">
            {unanchoredVisible.every(
              ({ passageType }) => passageType === WORK_COMMENTS_TYPE,
            )
              ? 'Unanchored'
              : 'Unanchored — no longer attached to any text'}
          </p>
          <div className="flex flex-col gap-2">
            {unanchoredVisible.map(({ thread }) => (
              <CommentThreadCard
                key={thread.uuid}
                thread={thread}
                currentUserId={currentUserId}
                selected={focusedComment === thread.uuid}
                actions={actions}
                onHover={setHovered}
                onSelect={setFocusedComment}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

/** Replaces a comment anywhere in a passage's threads with a deeper read of it. */
const graftBranch = (
  passage: PassageComments,
  branch: CommentThread,
): PassageComments => {
  const graft = (comment: CommentThread): CommentThread =>
    comment.uuid === branch.uuid
      ? branch
      : { ...comment, replies: comment.replies.map(graft) };

  return {
    ...passage,
    anchored: passage.anchored.map((entry) => ({
      ...entry,
      thread: graft(entry.thread),
    })),
    unanchored: passage.unanchored.map(graft),
  };
};
