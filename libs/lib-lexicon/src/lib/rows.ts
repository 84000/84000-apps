import { join } from 'node:path';
import { cutHeadwords } from './cut-headwords';
import { extractEquivalents, isDamaged } from './equivalents';
import type { Dictionary } from './manifest';
import { normalizeHeadword, normalizeKey } from './normalize';
import { plainText } from './plain-text';
import { readStarDict } from './stardict';

export type EntryRow = {
  position: number;
  headword: string;
  headwordNormalized: string;
  definition: string;
  definitionText: string;
};
export type KeyRow = {
  entryPosition: number;
  position: number;
  key: string;
  keyNormalized: string;
};
export type EquivalentRow = {
  entryPosition: number;
  position: number;
  language: string;
  term: string;
  termNormalized: string;
};
/** Everything `lexicon` stores for one dictionary. */
export type DictionaryRows = {
  entries: EntryRow[];
  keys: KeyRow[];
  equivalents: EquivalentRow[];
  checksums: Record<string, string>;
  withoutEquivalents: number;
  damaged: number;
  /** Keys rejoined from cut headwords, for a dictionary with that rule. */
  cutHeadwordKeys?: number;
};

/**
 * Reads a dictionary's files and works out every row to store. `loaded` is every
 * dictionary the manifest loads. Only a dictionary with `recover_cut_headwords`
 * reads them.
 */
export const buildRows = (
  dictionary: Dictionary,
  filesDir: string,
  loaded: Dictionary[],
): DictionaryRows => {
  const { slug, files, languages, equivalents: marking } = dictionary;
  const bundle = readStarDict(join(filesDir, files));

  const entries = bundle.entries.map(
    ({ headword, definition, type }, position): EntryRow => {
      const definitionText = plainText(definition, type);
      return {
        position,
        headword,
        headwordNormalized: normalizeHeadword(
          headword,
          languages.headword_spelling,
          definitionText,
        ),
        definition,
        definitionText,
      };
    },
  );

  const { key_spelling: keySpelling } = languages;
  if (bundle.keys.length > 0 && !keySpelling) {
    throw new Error(`${slug} has lookup keys, so it needs a key_spelling`);
  }
  const keys = bundle.keys.map(
    ({ key, entry }, position): KeyRow => ({
      entryPosition: entry,
      position,
      key,
      keyNormalized: normalizeKey(
        key,
        keySpelling ?? languages.headword_spelling,
        entries[entry].headwordNormalized,
      ),
    }),
  );

  const cut = dictionary.recover_cut_headwords
    ? cutHeadwords(slug, entries, loaded, filesDir)
    : undefined;
  for (const { entryPosition, word } of cut ?? []) {
    keys.push({
      entryPosition,
      position: keys.length,
      key: word,
      keyNormalized: word,
    });
  }

  const equivalents: EquivalentRow[] = [];
  let withoutEquivalents = 0;
  let damaged = 0;
  for (const { position: entryPosition, definitionText } of entries) {
    const found = marking
      ? extractEquivalents(definitionText, marking.pattern, marking.spelling)
      : [];
    if (found.length === 0) withoutEquivalents += 1;
    if (marking && isDamaged(definitionText, marking.spelling)) damaged += 1;
    found.forEach((equivalent, position) =>
      equivalents.push({
        entryPosition,
        position,
        language: marking?.language ?? '',
        ...equivalent,
      }),
    );
  }

  return {
    entries,
    keys,
    equivalents,
    checksums: bundle.checksums,
    withoutEquivalents,
    damaged,
    cutHeadwordKeys: cut?.length,
  };
};
