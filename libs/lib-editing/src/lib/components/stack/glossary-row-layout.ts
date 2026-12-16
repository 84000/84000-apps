import {
  definitionLayout,
  type DefinitionLayout,
  type GlossaryEntry,
} from '@eightyfourthousand/data-access';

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
