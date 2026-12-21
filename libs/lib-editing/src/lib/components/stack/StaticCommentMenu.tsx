'use client';

import {
  createComment,
  createCommentAnchor,
  createGraphQLClient,
} from '@eightyfourthousand/client-graphql';
import {
  Button,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
  toast,
} from '@eightyfourthousand/design-system';
import { MessageSquarePlusIcon, TriangleAlertIcon } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

import {
  CommentComposer,
  closeComposerMentionList,
  isInCommentComposerPopup,
} from '../shared/comments';
import { useNavigation } from '../shared/NavigationContext';
import type { StackController } from './StackController';
import {
  addCommentMarkToPassageDoc,
  staticSelectionFromRange,
  type StaticSelection,
} from './static-comment';

const TOOLBAR_GAP_PX = 8;
const VIEWPORT_MARGIN_PX = 16;

const toolbarPosition = (selection: StaticSelection) => {
  const { rect } = selection;
  const centerX = rect.left + rect.width / 2;
  const maxX =
    typeof window !== 'undefined'
      ? Math.max(VIEWPORT_MARGIN_PX, window.innerWidth - VIEWPORT_MARGIN_PX)
      : centerX;
  const left = Math.min(Math.max(centerX, VIEWPORT_MARGIN_PX), maxX);
  const above = rect.top >= 48;
  return {
    left,
    top: above ? rect.top - TOOLBAR_GAP_PX : rect.bottom + TOOLBAR_GAP_PX,
    transform: above ? 'translate(-50%, -100%)' : 'translate(-50%, 0)',
  };
};

/**
 * Floating selection menu for read-only studio passages.
 *
 * Lets `editor.read` users (and editors with Read-Only toggled on) anchor a
 * new comment thread to a text selection on a static passage row without
 * mounting TipTap or writing passage content.
 */
export const StaticCommentMenu = ({
  controller,
  containerRef,
}: {
  controller: StackController;
  containerRef: RefObject<HTMLDivElement | null>;
}) => {
  const [selection, setSelection] = useState<StaticSelection | null>(null);
  const [open, setOpen] = useState(false);
  const openRef = useRef(false);
  const { setFocusedComment, updatePanel, refreshComments } = useNavigation();

  useEffect(() => {
    openRef.current = open;
  }, [open]);

  const readSelection = useCallback(() => {
    if (openRef.current) return;
    const container = containerRef.current;
    if (!container) {
      setSelection(null);
      return;
    }
    const browserSelection = window.getSelection();
    if (
      !browserSelection ||
      browserSelection.rangeCount === 0 ||
      browserSelection.isCollapsed
    ) {
      setSelection(null);
      return;
    }
    const hit = staticSelectionFromRange(
      browserSelection.getRangeAt(0),
      container,
    );
    if (!hit) {
      setSelection(null);
      return;
    }
    const doc = controller.work.store.peek(hit.passageUuid);
    if (doc && hit.end > doc.text.length) {
      setSelection(null);
      return;
    }
    setSelection(hit);
  }, [containerRef, controller]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const onSync = () => readSelection();
    document.addEventListener('selectionchange', onSync);
    container.addEventListener('mouseup', onSync);
    container.addEventListener('keyup', onSync);
    window.addEventListener('scroll', onSync, true);
    window.addEventListener('resize', onSync);

    return () => {
      document.removeEventListener('selectionchange', onSync);
      container.removeEventListener('mouseup', onSync);
      container.removeEventListener('keyup', onSync);
      window.removeEventListener('scroll', onSync, true);
      window.removeEventListener('resize', onSync);
    };
  }, [containerRef, readSelection]);

  const fail = (message: string) =>
    toast(message, {
      icon: <TriangleAlertIcon className="size-4 text-warning" />,
    });

  const handleOpenChange = useCallback(
    (next: boolean) => {
      openRef.current = next;
      setOpen(next);
      if (!next) {
        readSelection();
      }
    },
    [readSelection],
  );

  const finishAndFocus = (commentUuid: string) => {
    openRef.current = false;
    setOpen(false);
    setSelection(null);
    window.getSelection()?.removeAllRanges();
    refreshComments();
    setFocusedComment(commentUuid);
    updatePanel({
      name: 'left',
      state: { open: true, tab: 'comments', hash: commentUuid },
    });
  };

  const submit = async (content: string) => {
    if (!selection) return;
    const { passageUuid, start, end } = selection;
    const doc = controller.work.store.peek(passageUuid);
    if (doc?.isDirty) {
      fail('Save your changes to this passage before adding a comment.');
      return;
    }

    const client = createGraphQLClient();

    let created;
    try {
      created = await createComment({
        client,
        entityUuid: passageUuid,
        entityType: 'passage',
        content,
      });
    } catch (error) {
      console.error('Error creating comment:', error);
      created = undefined;
    }

    if (!created?.success || !created.comment) {
      fail(
        created?.error ?? 'Could not start the comment. Nothing was changed.',
      );
      return;
    }

    const commentUuid = created.comment.uuid;
    const meta = controller.getMeta(passageUuid);

    let anchored;
    try {
      anchored = await createCommentAnchor({
        client,
        commentUuid,
        passageUuid,
        start,
        end,
        toh: meta?.toh,
      });
    } catch (error) {
      console.error('Error creating comment anchor:', error);
      anchored = undefined;
    }

    if (!anchored?.success || !anchored.anchor) {
      fail(
        anchored?.error ??
          'Comment was saved, but its highlight could not be anchored.',
      );
      finishAndFocus(commentUuid);
      return;
    }

    const currentDoc = controller.work.store.peek(passageUuid);
    if (currentDoc) {
      addCommentMarkToPassageDoc(currentDoc, {
        annotationUuid: anchored.anchor.annotationUuid,
        commentUuid,
        start: anchored.anchor.start,
        end: anchored.anchor.end,
        toh: meta?.toh,
      });
    }

    finishAndFocus(commentUuid);
  };

  if (!selection) return null;

  return (
    <TooltipProvider>
      <div
        data-static-comment-menu=""
        className="fixed z-40 flex items-center rounded-md border border-border bg-background shadow-md"
        style={toolbarPosition(selection)}
      >
        <Popover open={open} onOpenChange={handleOpenChange}>
          <Tooltip>
            <TooltipTrigger asChild>
              <PopoverTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="px-2 rounded-none flex-shrink-0"
                  aria-label="Comment on selection"
                  onMouseDown={(e) => e.preventDefault()}
                >
                  <MessageSquarePlusIcon
                    className="size-4 text-muted-foreground"
                    strokeWidth={2.5}
                  />
                </Button>
              </PopoverTrigger>
            </TooltipTrigger>
            <TooltipContent>Comment on selection</TooltipContent>
          </Tooltip>
          <PopoverContent
            className="w-72 shadow-xl rounded-md border p-2"
            align="center"
            onEscapeKeyDown={(e) => {
              if (closeComposerMentionList(e)) e.preventDefault();
            }}
            onInteractOutside={(e) => {
              if (isInCommentComposerPopup(e.target)) e.preventDefault();
            }}
          >
            <CommentComposer
              placeholder="Add a comment…"
              submitLabel="Comment"
              autoFocus
              onSubmit={submit}
              onCancel={() => handleOpenChange(false)}
            />
          </PopoverContent>
        </Popover>
      </div>
    </TooltipProvider>
  );
};
