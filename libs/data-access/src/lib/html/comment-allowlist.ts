import type { ElementDecision, ElementFilter, HtmlAllowlist } from './sanitize';
import {
  mentionLinkAttributes,
  storedMentionItems,
  type StoredMentionItem,
} from './mention-items';

/** The most mention items one comment may hold, across all its mentions. */
export const MAX_COMMENT_MENTIONS = 50;

const KEEP: ElementDecision = { action: 'keep' };
const UNWRAP: ElementDecision = { action: 'unwrap' };

/** The hidden block an imported comment may end with, kept with its data. */
const legacyBlock = (attributes: Record<string, string>): ElementDecision => {
  const uuid = attributes['data-legacy-annotation-uuid'];
  if (!uuid) return UNWRAP;

  const content = attributes['data-legacy-content'];
  return {
    action: 'keep',
    attributes: {
      hidden: '',
      'data-legacy-annotation-uuid': uuid,
      ...(content !== undefined ? { 'data-legacy-content': content } : {}),
    },
    empty: true,
  };
};

/**
 * The structure a comment body may hold, beyond its tags: a `span` only as a
 * mention, an `a` only as a mention's link, a `div` only as the legacy block.
 *
 * A mention is kept when its `data-items` hold (see `storedMentionItems`) and
 * the comment's mention count stays within `MAX_COMMENT_MENTIONS`. Its
 * `data-items` are rewritten from the checked items, and its links are rebuilt
 * from them in order, one item per link, so a link always goes where its item
 * points. Anything else inside a mention is unwrapped.
 */
const commentElements = (): ElementFilter => {
  let mentionCount = 0;
  // Per open element: the mention it is, with its links' items still to place.
  const open: ({ items: StoredMentionItem[] } | null)[] = [];

  const decide = (
    tag: string,
    attributes: Record<string, string>,
  ): [ElementDecision, { items: StoredMentionItem[] } | null] => {
    const parent = open[open.length - 1];
    const insideMention = open.some((frame) => frame !== null);

    if (insideMention) {
      const item = tag === 'a' && parent ? parent.items.shift() : undefined;
      return item
        ? [{ action: 'keep', attributes: mentionLinkAttributes(item) }, null]
        : [UNWRAP, null];
    }

    if (tag === 'span' && attributes['data-type'] === 'mention') {
      const items = storedMentionItems(
        attributes['data-items'],
        MAX_COMMENT_MENTIONS - mentionCount,
      );
      if (!items) return [UNWRAP, null];

      mentionCount += items.length;
      return [
        {
          action: 'keep',
          attributes: {
            class: 'mention-container',
            'data-type': 'mention',
            'data-items': JSON.stringify(items),
          },
        },
        { items: [...items] },
      ];
    }

    if (tag === 'span' || tag === 'a') return [UNWRAP, null];
    if (tag === 'div') return [legacyBlock(attributes), null];
    return [KEEP, null];
  };

  return {
    open: (tag, attributes) => {
      const [decision, frame] = decide(tag, attributes);
      open.push(frame);
      return decision;
    },
    close: () => {
      open.pop();
    },
  };
};

/**
 * What a comment body may hold: paragraphs, line breaks and the editor's
 * mentions, plus the hidden block some imported comments end with.
 *
 * Widen this and the comment composer together: whatever the composer cannot
 * show is dropped the first time someone edits the comment.
 */
export const COMMENT_ALLOWLIST: HtmlAllowlist = {
  tags: ['p', 'br', 'span', 'a', 'div'],
  attributes: {
    span: ['class', 'data-type', 'data-items'],
    a: [
      'class',
      'type',
      'uuid',
      'entity',
      'entity-type',
      'href',
      'target',
      'rel',
    ],
    div: ['hidden', 'data-legacy-annotation-uuid', 'data-legacy-content'],
  },
  elements: commentElements,
  booleanAttributes: ['hidden'],
};

/**
 * Whether a sanitized comment body holds a mention. Only a mention survives
 * the comment allowlist as a `span`, and text cannot hold a raw `<`.
 */
export const commentHasMention = (html: string): boolean =>
  /<span[\s>]/.test(html);
