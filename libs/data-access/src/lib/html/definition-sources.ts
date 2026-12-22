/** Whose text a part of a published definition is: the 84000 standard, or the work's own. */
export type DefinitionSource = 'standard' | 'work';

/** One part of a definition; `source` is null where the definition is not marked. */
export interface DefinitionPart {
  source: DefinitionSource | null;
  html: string;
}

/** The wrapper publishing puts around each part of a definition. */
const OPENING = /<div data-definition-source="(standard|work)">/;

/** The wrapper's closing tag: the last one before the next part, or the end. */
const CLOSING = /<\/div>(\s*)$/;

/**
 * A published definition as its marked parts, in order, without the wrappers.
 * A definition that is not marked is one part, unchanged.
 */
export const splitDefinitionSources = (html: string): DefinitionPart[] => {
  const [before, ...marked] = html.split(OPENING);
  if (!marked.length) return [{ source: null, html }];

  const parts: DefinitionPart[] = [];
  if (before.trim()) parts.push({ source: null, html: before });
  // `split` puts each captured source before the text that follows it.
  for (let i = 0; i < marked.length; i += 2) {
    parts.push({
      source: marked[i] as DefinitionSource,
      html: marked[i + 1].replace(CLOSING, '$1'),
    });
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
