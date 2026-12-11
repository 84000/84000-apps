const NAMED_ENTITIES: Record<string, string> = {
  nbsp: ' ',
  quot: '"',
  apos: "'",
  lt: '<',
  gt: '>',
  amp: '&',
};

const decodeHtmlEntities = (text: string): string =>
  text.replace(
    /&(#x[0-9a-f]+|#\d+|nbsp|quot|apos|lt|gt|amp);/gi,
    (match, body: string) => {
      if (body.startsWith('#x') || body.startsWith('#X')) {
        const code = Number.parseInt(body.slice(2), 16);
        return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : match;
      }
      if (body.startsWith('#')) {
        const code = Number.parseInt(body.slice(1), 10);
        return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : match;
      }
      return NAMED_ENTITIES[body.toLowerCase()] ?? match;
    },
  );

/**
 * Strips comment markup to plain text, preserving paragraph and line breaks
 * and dropping hidden legacy metadata blocks.
 */
export const commentHtmlToPlainText = (html: string): string => {
  if (!html) return '';

  const withoutHidden = html.replace(
    /<div\b[^>]*\bhidden\b[^>]*>[\s\S]*?<\/div>/gi,
    '',
  );

  const withBreaks = withoutHidden
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div)>\s*<(?:p|div)\b[^>]*>/gi, '\n')
    .replace(/<\/(?:p|div)>/gi, '\n');

  const withoutTags = withBreaks.replace(
    /<\/?[a-z][a-z0-9-]*(?:\s[^>]*)?\/?>/gi,
    '',
  );

  return decodeHtmlEntities(withoutTags)
    .replace(/\r\n?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
};
