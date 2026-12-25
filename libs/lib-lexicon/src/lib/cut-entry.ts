import type { DictionaryEntry } from './lookup';

const MAX_DEFINITION = 2_000;
const MAX_EQUIVALENTS = 20;

/** An entry short enough to list among others, saying what was cut. */
export const cutEntry = <T extends DictionaryEntry>(entry: T) => {
  const { definition, equivalents } = entry;
  const definitionTruncated = definition.length > MAX_DEFINITION;
  return {
    ...entry,
    definition: definitionTruncated
      ? // Never half of a character.
        definition.slice(0, MAX_DEFINITION).replace(/[\ud800-\udbff]$/, '')
      : definition,
    definitionTruncated,
    equivalents: equivalents.slice(0, MAX_EQUIVALENTS),
    equivalentsTruncated: equivalents.length > MAX_EQUIVALENTS,
  };
};
