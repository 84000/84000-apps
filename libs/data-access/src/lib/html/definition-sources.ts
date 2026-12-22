/** Whose text a part of a published definition is: the 84000 standard, or the work's own. */
export type DefinitionSource = 'standard' | 'work';

/** One part of a definition; `source` is null where the definition is not marked. */
export interface DefinitionPart {
  source: DefinitionSource | null;
  html: string;
}

/** The wrapper publishing puts around each part of a definition. */
const OPENING = /<div data-definition-source="(standard|work)">/;

/**
 * Where a wrapper closes in the HTML after its opening tag, past any divs of
 * the definition's own. Where those don't balance, the last closing tag.
 */
const closingIndex = (html: string): number => {
  let depth = 1;
  for (const tag of html.matchAll(/<(\/?)div\b[^>]*>/gi)) {
    depth += tag[1] ? -1 : 1;
    if (!depth) return tag.index;
  }
  return html.lastIndexOf('</div>');
};

/**
 * A published definition as its marked parts, in order, without the wrappers.
 * HTML outside them is a part with no source, and a definition that is not
 * marked is one such part, unchanged.
 */
export const splitDefinitionSources = (html: string): DefinitionPart[] => {
  const [before, ...marked] = html.split(OPENING);
  if (!marked.length) return [{ source: null, html }];

  const parts: DefinitionPart[] = [];
  // Whitespace around a wrapper stays with its part: it is nothing to draw.
  let lead = before;
  if (before.trim()) {
    parts.push({ source: null, html: before });
    lead = '';
  }
  // `split` puts each captured source before the text that follows it.
  for (let i = 0; i < marked.length; i += 2) {
    const source = marked[i] as DefinitionSource;
    const rest = marked[i + 1];
    const end = closingIndex(rest);
    const content = lead + (end < 0 ? rest : rest.slice(0, end));
    lead = '';
    const after = end < 0 ? '' : rest.slice(end + '</div>'.length);
    if (after.trim()) {
      parts.push({ source, html: content }, { source: null, html: after });
    } else {
      parts.push({ source, html: content + after });
    }
  }
  return parts;
};

/** A definition without the wrappers publishing adds, its text unchanged. */
export const stripDefinitionSources = (html: string): string =>
  splitDefinitionSources(html)
    .map((part) => part.html)
    .join('');

/**
 * Whether a part says whose it is. The standard always does; the work's own
 * text only where it follows the standard.
 */
export const isDefinitionSourceLabeled = (
  source: DefinitionSource | null,
  previous?: DefinitionSource | null,
): boolean =>
  source === 'standard' || (source === 'work' && previous === 'standard');
