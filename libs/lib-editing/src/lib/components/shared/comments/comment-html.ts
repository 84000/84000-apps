/** A tag's attributes, quoted values included, so a `>` in a value cannot end it. */
const ATTRIBUTES = `(?:[^>"']|"[^"]*"|'[^']*')*`;

/** One tag, opening or closing. */
const TAG = new RegExp(`(<${ATTRIBUTES}>)`);

/**
 * The hidden block a comment imported from the legacy annotations ends with:
 * `<div hidden data-legacy-annotation-uuid="…" data-legacy-content="…"></div>`.
 */
const LEGACY_BLOCK = new RegExp(
  `<div\\b${ATTRIBUTES}\\bdata-legacy-annotation-uuid\\b${ATTRIBUTES}>\\s*</div>`,
  'gi',
);

/**
 * A stored comment split into what a person edits and the hidden legacy
 * blocks it carries, verbatim, in order.
 *
 * The blocks never reach the composer: it cannot show what it does not hold,
 * nor let anyone delete it. `joinLegacyBlocks` puts them back, last.
 */
export const splitLegacyBlocks = (
  html: string,
): { body: string; legacy: string } => {
  const blocks = html.match(LEGACY_BLOCK) ?? [];
  return {
    body: blocks.length ? html.replace(LEGACY_BLOCK, '') : html,
    legacy: blocks.join(''),
  };
};

/**
 * A body with its legacy blocks after it. Nothing to send stays nothing, so
 * an emptied comment cannot be saved as a hidden block alone.
 */
export const joinLegacyBlocks = (body: string, legacy: string): string =>
  body ? `${body}${legacy}` : '';

/**
 * A stored body as markup the composer can read.
 *
 * A body sanitized on write is paragraphs already. One a client sent as bare
 * text kept only its newlines, so a blank line starts a paragraph and a
 * single newline is a break, as the old composer wrote them. String work
 * only: it runs before the editor exists, server render included.
 */
export const editableCommentHtml = (body: string): string =>
  /<(p|br)\b/i.test(body)
    ? body
    : body
        .replace(/\r\n/g, '\n')
        .split(/\n{2,}/)
        .map((block) => block.trim())
        .filter(Boolean)
        .map((block) => `<p>${block.replace(/\n/g, '<br>')}</p>`)
        .join('');

/**
 * An http(s) URL in escaped text. Whitespace, markup and any escape but
 * `&amp;` end it.
 */
const URL_IN_ESCAPED_TEXT = /\bhttps?:\/\/(?:[^\s<>"&]|&amp;)+/gi;

/** Punctuation that reads as the end of the sentence, not the URL. */
const TRAILING_PUNCTUATION = /[.,;:!?'*’”»]$/;

const OPENING: Record<string, string> = { ')': '(', ']': '[', '}': '{' };

const count = (text: string, char: string) => text.split(char).length - 1;

/** Drops trailing punctuation, and a closing bracket the URL never opened. */
const trimUrl = (url: string): string => {
  let trimmed = url;
  for (;;) {
    const last = trimmed.slice(-1);
    // Before the `;` below, which would cut the escape in half.
    if (trimmed.endsWith('&amp;')) {
      trimmed = trimmed.slice(0, -'&amp;'.length);
    } else if (
      TRAILING_PUNCTUATION.test(trimmed) ||
      (OPENING[last] && count(trimmed, last) > count(trimmed, OPENING[last]))
    ) {
      trimmed = trimmed.slice(0, -1);
    } else {
      return trimmed;
    }
  }
};

/**
 * The stored fragment with its http(s) URLs as links that open in a new tab.
 *
 * For display only: what is stored stays text, so the composer and every
 * other reader see the URL as it was typed. Works on the escaped text between
 * tags, so a URL is already safe to put in a quoted attribute and markup typed
 * as text stays text. Attribute values (a mention's `data-items`, a legacy
 * block's content) are inside tags and text inside a link is left alone, so
 * mention markup passes through untouched.
 */
export const linkifyCommentHtml = (html: string): string => {
  // Text inside a link, such as a mention's label, is the link's already.
  let inLink = 0;
  return html
    .split(TAG)
    .map((part) => {
      if (part.startsWith('<')) {
        if (/^<a\b/i.test(part)) inLink += 1;
        else if (/^<\/a\s*>/i.test(part)) inLink = Math.max(0, inLink - 1);
        return part;
      }
      if (inLink) return part;
      return part.replace(URL_IN_ESCAPED_TEXT, (match) => {
        const url = trimUrl(match);
        if (/:\/\/$/.test(url)) return match;
        const rest = match.slice(url.length);
        return `<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>${rest}`;
      });
    })
    .join('');
};
