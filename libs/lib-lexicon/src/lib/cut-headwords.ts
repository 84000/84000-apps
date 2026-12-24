import { join } from 'node:path';
import type { Dictionary } from './manifest';
import { normalizeHeadword, normalizeTibetan } from './normalize';
import type { EntryRow } from './rows';
import { readStarDict } from './stardict';

/** A syllable of Wylie. It holds a letter, so `...` isn't one. */
const SYLLABLE = String.raw`(?=[a-zA-Z'+.-]*[a-zA-Z])[a-zA-Z'+.-]+`;
/** One to three syllables and a shad. The file wraps lines between them. */
const OPENING = new RegExp(`^${SYLLABLE}(?:\\s+${SYLLABLE}){0,2}(?=/)`);
/** Alone before a shad, these end the headword and need no confirming. */
const PARTICLE = /^(?:pa|po|ma|mo)$/;

/** A failure names the dictionary, which isn't the one being imported. */
const entriesOf = (slug: string, ifoPath: string) => {
  try {
    return readStarDict(ifoPath).entries;
  } catch (error) {
    throw new Error(`reading ${slug}: ${(error as Error).message}`);
  }
};

/** The headwords of every Tibetan dictionary but `slug`, as a lookup matches them. */
const otherHeadwords = (
  slug: string,
  loaded: Dictionary[],
  filesDir: string,
): Set<string> => {
  const words = new Set<string>();
  for (const { slug: other, languages, files } of loaded) {
    if (other === slug || languages.headword !== 'bo') continue;
    for (const { headword } of entriesOf(other, join(filesDir, files))) {
      words.add(normalizeHeadword(headword, languages.headword_spelling));
    }
  }
  return words;
};

/**
 * The full words of headwords that lost their last syllables to the start of
 * the definition: `thugs mug`, defined `pa/ …`, is `thugs mug pa`. A lone
 * particle before the shad is always rejoined. Other syllables could be a
 * synonym, so they are rejoined only when the result is a headword in another
 * of the `loaded` dictionaries.
 */
export const cutHeadwords = (
  slug: string,
  entries: EntryRow[],
  loaded: Dictionary[],
  filesDir: string,
): { entryPosition: number; word: string }[] => {
  const known = otherHeadwords(slug, loaded, filesDir);
  return entries.flatMap(({ position, headwordNormalized, definitionText }) => {
    const opening = OPENING.exec(definitionText)?.[0];
    if (!opening) return [];
    const word = normalizeTibetan(`${headwordNormalized} ${opening}`);
    if (!PARTICLE.test(opening) && !known.has(word)) return [];
    return [{ entryPosition: position, word }];
  });
};
