'use client';

import {
  DEFAULT_HOVER_CARD_CLOSE_DELAY,
  DEFAULT_HOVER_CARD_OPEN_DELAY,
} from '@eightyfourthousand/design-system';
import { isInBounds } from '@eightyfourthousand/lib-utils';
import {
  ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { TranslationHoverCard } from './TranslationHoverCard';
import { GlossaryInstance } from '../editor/extensions/GlossaryInstance/GlossaryInstance';
import { EndNoteLinkHoverContent } from '../editor/extensions/EndNoteLink/EndNoteLinkHoverContent';
import { LinkHoverContent } from '../editor/extensions/Link/LinkHoverContent';
import { InternalLinkHoverContent } from '../editor/extensions/InternalLink/InternalLinkHoverContent';
import { MentionHoverContent } from '../editor/extensions/Mention/MentionHoverContent';
import { Editor } from '@tiptap/core';
import { getEditorForElement } from '../editor/util';
import { COMMENT_COMPOSER_ATTRIBUTE } from './comments/selectors';
import { useNavigation } from './NavigationContext';

export type HoverCardType =
  | 'glossaryInstance'
  | 'endNoteLink'
  | 'link'
  | 'internalLink'
  | 'mention';

const TYPE_ATTRIBUTE_MAP: Record<HoverCardType, string> = {
  glossaryInstance: 'uuid',
  endNoteLink: 'uuid',
  link: 'uuid',
  internalLink: 'uuid',
  mention: 'uuid',
};

export const HoverCardProvider = ({
  openDelay = DEFAULT_HOVER_CARD_OPEN_DELAY,
  closeDelay = DEFAULT_HOVER_CARD_CLOSE_DELAY,
  typeMap = TYPE_ATTRIBUTE_MAP,
  enabled = true,
  children,
}: {
  closeDelay?: number;
  openDelay?: number;
  typeMap?: Record<string, string>;
  enabled?: boolean;
  children: ReactNode;
}) => {
  const { editable, requestEditorFor } = useNavigation();
  const containerRef = useRef<HTMLDivElement>(null);
  const timeoutRef = useRef<NodeJS.Timeout>(null);

  // The editor holding this anchor, when one is mounted over it. Absent is
  // ordinary rather than exceptional: most of a virtualized work is static
  // HTML, and a card's content comes from the navigation fetchers by uuid, not
  // from a document. Only the editing actions need one, and they ask for it
  // when they are used.
  const getEditorForAnchor = useCallback(
    (anchorEl: HTMLElement): Editor | undefined =>
      getEditorForElement(anchorEl),
    [],
  );

  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [card, setCard] = useState<HTMLElement | null>(null);
  const [uuid, setUuid] = useState<string>();
  const [cardType, setCardType] = useState<HoverCardType>();
  const [isHoveringAnchor, setIsHoveringAnchor] = useState(false);
  const [isHoveringCard, setIsHoveringCard] = useState(false);
  const [isEditing, setIsEditing] = useState(false);

  // A card open when the work stops being edited may be part way through an
  // edit, which its read-only form cannot show or finish. Close it.
  const [wasEditable, setWasEditable] = useState(editable);
  if (editable !== wasEditable) {
    setWasEditable(editable);
    if (!editable) {
      setAnchor(null);
      setUuid(undefined);
      setCardType(undefined);
      setIsHoveringAnchor(false);
      setIsHoveringCard(false);
      setIsEditing(false);
    }
  }

  // Get the editor for the current anchor
  const editor = useMemo(() => {
    if (!anchor) return undefined;
    return getEditorForAnchor(anchor);
  }, [anchor, getEditorForAnchor]);

  const closeWithDelay = useCallback(() => {
    timeoutRef.current = setTimeout(() => {
      setAnchor(null);
      setUuid(undefined);
      setCardType(undefined);
    }, closeDelay);
  }, [closeDelay]);

  const closeImmediately = useCallback(() => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
    }
    setAnchor(null);
    setUuid(undefined);
    setCardType(undefined);
    setIsHoveringAnchor(false);
    setIsHoveringCard(false);
    setIsEditing(false);
  }, []);

  useEffect(() => {
    if (!enabled) {
      return;
    }
    const editorEl = containerRef.current;
    if (!editorEl) {
      return;
    }
    const types = Object.keys(typeMap)
      .map((type) => `[type="${type}"]`)
      .join(', ');

    const handleMouseOver = (event: MouseEvent) => {
      if (isHoveringAnchor || isHoveringCard) {
        return;
      }

      const target = (event.target as HTMLDivElement).closest<HTMLElement>(
        types,
      );

      if (!target) {
        return;
      }

      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }

      timeoutRef.current = setTimeout(() => {
        const typeAttr = target.getAttribute('type');
        if (!typeAttr) {
          return;
        }

        const attribute = typeMap[typeAttr];

        if (!attribute) {
          return;
        }

        const uuidAttr = target.getAttribute(attribute);

        setCardType(typeAttr as HoverCardType);
        if (uuidAttr) {
          setIsHoveringAnchor(true);
          setAnchor(target);
          setUuid(uuidAttr);
        }
      }, openDelay);
    };

    const handleMouseLeave = (event: MouseEvent) => {
      const target = (event.target as HTMLDivElement).closest<HTMLElement>(
        types,
      );

      if (!target) {
        return;
      }

      setIsHoveringAnchor(false);
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeImmediately();
      }
    };

    const handleDragStart = () => {
      closeImmediately();
    };

    editorEl.addEventListener('mouseenter', handleMouseOver, true);
    editorEl.addEventListener('mouseleave', handleMouseLeave, true);
    editorEl.addEventListener('dragstart', handleDragStart, true);
    document.addEventListener('keydown', handleEscape, true);

    return () => {
      editorEl.removeEventListener('mouseenter', handleMouseOver, true);
      editorEl.removeEventListener('mouseleave', handleMouseLeave, true);
      editorEl.removeEventListener('dragstart', handleDragStart, true);
      document.removeEventListener('keydown', handleEscape, true);
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
    };
  }, [
    enabled,
    containerRef,
    typeMap,
    openDelay,
    closeDelay,
    isHoveringAnchor,
    isHoveringCard,
    closeImmediately,
  ]);

  useEffect(() => {
    if (!enabled) {
      return;
    }
    const handleMouseMove = (evt: MouseEvent) => {
      if (!card) {
        return;
      }

      const inCardBounds = isInBounds(evt, card);
      const inAnchorBounds = anchor ? isInBounds(evt, anchor) : false;
      if (inCardBounds) {
        evt.stopPropagation();
      }

      setIsHoveringAnchor(inAnchorBounds);
      setIsHoveringCard(inCardBounds);
    };

    document.addEventListener('mousemove', handleMouseMove);

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
    };
  }, [enabled, card, anchor, closeDelay]);

  useEffect(() => {
    if (!enabled || !card) {
      return;
    }

    const stopPropagation = (e: Event) => {
      e.stopPropagation();
    };

    // Stop all mouse events from propagating
    const events = ['mouseenter', 'mouseleave', 'mouseover', 'mouseout'];

    events.forEach((eventType) => {
      card.addEventListener(eventType, stopPropagation, true);
    });

    return () => {
      events.forEach((eventType) => {
        card.removeEventListener(eventType, stopPropagation, true);
      });
    };
  }, [enabled, card]);

  useEffect(() => {
    if (!enabled) {
      return;
    }
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
    }

    // Don't close while editing or hovering
    if (isEditing || isHoveringAnchor || isHoveringCard) {
      return;
    }

    closeWithDelay();
  }, [
    enabled,
    isEditing,
    isHoveringAnchor,
    isHoveringCard,
    closeDelay,
    closeWithDelay,
  ]);

  // Handle click outside to dismiss the hover card
  useEffect(() => {
    if (!enabled) {
      return;
    }
    if (!card && !anchor) {
      return;
    }

    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement;

      // Check if click is inside the card or anchor
      const isInsideCard = card?.contains(target);
      const isInsideAnchor = anchor?.contains(target);

      if (!isInsideCard && !isInsideAnchor) {
        closeImmediately();
      }
    };

    document.addEventListener('mousedown', handleClickOutside);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [enabled, card, anchor, closeImmediately]);

  const renderCard = (uuid: string, type: string, anchorEl: HTMLElement) => {
    // A card renders without an editor; its actions resolve one on demand,
    // falling back to the host when nothing is mounted over the anchor.
    const requestEditor = async () =>
      getEditorForAnchor(anchorEl) ??
      (await requestEditorFor?.(anchorEl)) ??
      null;

    if (type === 'glossaryInstance') {
      const glossary = anchorEl.getAttribute('glossary') || '';
      return (
        <GlossaryInstance
          uuid={uuid}
          glossary={glossary}
          editor={editor}
          requestEditor={requestEditor}
          anchor={anchorEl}
          close={closeImmediately}
          setHoverCardEditing={setIsEditing}
          editable={editable}
        />
      );
    }
    if (type === 'endNoteLink') {
      const endNote = anchorEl.getAttribute('endNote') || '';
      return (
        <EndNoteLinkHoverContent
          uuid={uuid}
          endNote={endNote}
          editor={editor}
          requestEditor={requestEditor}
          anchor={anchorEl}
          close={closeImmediately}
          setHoverCardEditing={setIsEditing}
          editable={editable}
        />
      );
    }
    if (type === 'link') {
      const href = anchorEl.getAttribute('href') || '';
      return (
        <LinkHoverContent
          uuid={uuid}
          href={href}
          editor={editor}
          requestEditor={requestEditor}
          anchor={anchorEl}
          close={closeImmediately}
          setHoverCardEditing={setIsEditing}
          editable={editable}
        />
      );
    }
    if (type === 'internalLink') {
      const entityType = anchorEl.getAttribute('entity-type') || '';
      const entity = anchorEl.getAttribute('entity') || '';
      return (
        <InternalLinkHoverContent
          uuid={uuid}
          entityType={entityType}
          entity={entity}
          editor={editor}
          requestEditor={requestEditor}
          anchor={anchorEl}
          close={closeImmediately}
          setHoverCardEditing={setIsEditing}
          editable={editable}
        />
      );
    }
    if (type === 'mention') {
      const entityType = anchorEl.getAttribute('entity-type') || '';
      const entity = anchorEl.getAttribute('entity') || '';
      // Mentions inside comments (saved or being composed) do not support the
      // passage hover-card edits (language, quote style, highlight range, or
      // direct deletion outside edit mode), so their hover card stays read-only.
      const inComment = !!anchorEl.closest(
        `[data-comment-thread], [${COMMENT_COMPOSER_ATTRIBUTE}]`,
      );
      return (
        <MentionHoverContent
          uuid={uuid}
          entityType={entityType}
          entity={entity}
          editor={editor}
          requestEditor={requestEditor}
          anchor={anchorEl}
          close={closeImmediately}
          setHoverCardEditing={setIsEditing}
          editable={editable && !inComment}
        />
      );
    }
    return null;
  };

  // Whether cards are drawn is the host's call (`enabled`); whether they edit
  // is whether the work is being edited, an application-level fact read from
  // the navigation context rather than from the editor under the pointer.
  // An internal link's card only shows its raw target, which is for editors.
  const shouldShowCard =
    enabled &&
    anchor &&
    uuid &&
    cardType &&
    (editable || cardType !== 'internalLink');

  return (
    <>
      <div className="size-full" ref={containerRef}>
        {children}
      </div>
      {shouldShowCard && (
        <TranslationHoverCard className="p-0" anchor={anchor} setCard={setCard}>
          {renderCard(uuid, cardType, anchor)}
        </TranslationHoverCard>
      )}
    </>
  );
};
