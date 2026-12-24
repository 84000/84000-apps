import type { DictionaryEntry } from './source';

/** Leaves the citation out of a dictionary that has none. */
export const withCitation = <T extends { citation?: string | null }>({
  citation,
  ...dictionary
}: T) => ({ ...dictionary, ...(citation ? { citation } : {}) });

/**
 * An entry as the tools return it: without an empty citation, and with an
 * equivalent's normalized form only where it adds something.
 */
export const toOutput = <T extends DictionaryEntry>(entry: T) => ({
  ...entry,
  dictionary: withCitation(entry.dictionary),
  equivalents: entry.equivalents.map(({ language, term, normalized }) =>
    normalized === term ? { language, term } : { language, term, normalized },
  ),
});
