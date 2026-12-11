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

/** Marks a comment composer. */
export const COMMENT_COMPOSER_ATTRIBUTE = 'data-comment-composer';

/** Marks a dialog a comment composer opened, such as Insert mention. */
export const COMMENT_COMPOSER_POPUP_ATTRIBUTE = 'data-comment-composer-popup';

/**
 * Whether `target` sits in a popup a comment composer opened: its Insert
 * mention dialog, or the `@` list while the composer has focus (the list is
 * open only while its editor does).
 */
export const isInCommentComposerPopup = (target: EventTarget | null) => {
  if (!(target instanceof Element)) return false;
  if (target.closest(`[${COMMENT_COMPOSER_POPUP_ATTRIBUTE}]`)) return true;
  return (
    !!target.closest('[data-tippy-root]') &&
    !!document.activeElement?.closest(`[${COMMENT_COMPOSER_ATTRIBUTE}]`)
  );
};
