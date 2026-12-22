import {
  definitionLayout,
  type DefinitionLayout,
  type GlossaryEntry,
} from '@eightyfourthousand/data-access';
import { htmlToText } from '@eightyfourthousand/lib-utils';

/** Whether a definition has any words to show. */
export const hasDefinitionText = (html: string | null | undefined): boolean =>
  !!html && !!htmlToText(html);

/**
 * How a glossary row lays out its entry's definition. Until the authority's
 * standard is read (`undefined`) the row shows only the entry's own text.
 */
export const glossaryRowLayout = (
  entry: GlossaryEntry,
  standard: string | null | undefined,
): DefinitionLayout =>
  standard === undefined
    ? { own: true, standard: null }
    : definitionLayout(entry.definition, standard, entry.definitionRend);
