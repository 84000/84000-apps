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

const isMention = (tag: string, attributes: Record<string, string>) =>
  tag === 'span' && attributes['data-type'] === 'mention';

/** What an open element is to the filter: a mention, the legacy block, or neither. */
type Frame = { links: StoredMentionItem[] } | { legacy: true } | null;

/**
 * The structure a comment body may hold, beyond its tags: a `span` only as a
 * mention, an `a` only as a mention's link, a `div` only as the legacy block.
 *
 * A mention is kept when its `data-items` hold (see `storedMentionItems`) and
 * it has a link. It keeps one item per link it has, in order, dropping items
 * beyond that, so every stored item shows; its `data-items` are rewritten from
 * those, and each link is rebuilt from its item, so it goes where the item
 * points. Links beyond the items, and anything else inside a mention, are
 * unwrapped. Only stored items count towards `MAX_COMMENT_MENTIONS`; a mention
 * that would pass it is not stored.
 */
const commentElements = (): ElementFilter => {
  // From the survey: how many links sit directly in each mention, in order.
  const linkCounts: number[] = [];
  const surveyed: (number | null)[] = [];
  let mentionIndex = 0;
  let mentionCount = 0;
  const open: Frame[] = [];
  // How many open elements are a mention or the legacy block, so that "inside
  // one" is a constant-time check however deep the nesting.
  let enclosing = 0;

  const mention = (
    attributes: Record<string, string>,
    links: number,
  ): [ElementDecision, Frame] => {
    const items = storedMentionItems(attributes['data-items'])?.slice(0, links);
    if (!items?.length || mentionCount + items.length > MAX_COMMENT_MENTIONS) {
      return [UNWRAP, null];
    }

    mentionCount += items.length;
    const decision: ElementDecision = {
      action: 'keep',
      attributes: {
        class: 'mention-container',
        'data-type': 'mention',
        'data-items': JSON.stringify(items),
      },
    };
    return [decision, { links: items }];
  };

  const decide = (
    tag: string,
    attributes: Record<string, string>,
  ): [ElementDecision, Frame] => {
    // Counted for every mention span, kept or not, as the survey counted them.
    const links = isMention(tag, attributes)
      ? (linkCounts[mentionIndex++] ?? 0)
      : 0;

    if (enclosing > 0) {
      const parent = open[open.length - 1];
      const item =
        tag === 'a' && parent && 'links' in parent
          ? parent.links.shift()
          : undefined;
      return item
        ? [{ action: 'keep', attributes: mentionLinkAttributes(item) }, null]
        : [UNWRAP, null];
    }

    if (isMention(tag, attributes)) return mention(attributes, links);
    if (tag === 'span' || tag === 'a') return [UNWRAP, null];
    if (tag === 'div') {
      const decision = legacyBlock(attributes);
      return [decision, decision.action === 'keep' ? { legacy: true } : null];
    }
    return [KEEP, null];
  };

  return {
    survey: {
      open: (tag, attributes) => {
        const parent = surveyed[surveyed.length - 1];
        if (tag === 'a' && parent !== null && parent !== undefined) {
          linkCounts[parent] += 1;
        }
        if (isMention(tag, attributes)) {
          surveyed.push(linkCounts.length);
          linkCounts.push(0);
        } else {
          surveyed.push(null);
        }
      },
      close: () => {
        surveyed.pop();
      },
    },
    open: (tag, attributes) => {
      const [decision, frame] = decide(tag, attributes);
      open.push(frame);
      if (frame) enclosing += 1;
      return decision;
    },
    close: () => {
      if (open.pop()) enclosing -= 1;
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
