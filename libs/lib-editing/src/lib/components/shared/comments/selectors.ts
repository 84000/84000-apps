/**
 * Escapes a value for an attribute selector.
 *
 * An attribute selector takes a quoted string, so only quotes and backslashes
 * need escaping — and `CSS.escape`, which quotes an identifier instead, is not
 * available everywhere this runs.
 */
export const attributeValue = (value: string) =>
  value.replace(/["\\]/g, '\\$&');

/** Every rendered anchor of one comment thread, live editor or static row. */
export const anchorSelector = (commentUuid: string) =>
  `span[type="comment"][comment="${attributeValue(commentUuid)}"]`;

/** Marks a comment composer, which handles its own Escape. */
export const COMMENT_COMPOSER_ATTRIBUTE = 'data-comment-composer';

/**
 * Whether a key event comes from inside a comment composer. A popover or
 * dialog hosting one lets it have Escape, which closes the mention list
 * first and cancels the composer after.
 */
export const isInCommentComposer = (event: Event): boolean =>
  event.target instanceof Element &&
  !!event.target.closest(`[${COMMENT_COMPOSER_ATTRIBUTE}]`);
