import { normalizeHeadword, normalizeTibetan } from './normalize';

export const LEXICON_LANGUAGES = ['bo', 'sa', 'en'] as const;
/** Tibetan, Sanskrit or English. */
export type LexiconLanguage = (typeof LEXICON_LANGUAGES)[number];

/** What a query is compared with in one language. */
export type QueryForms = {
  language: LexiconLanguage;
  exact: string;
  /** Other spellings of the same word. Never holds `exact`. */
  variants: string[];
};

const TIBETAN = /[\u0f00-\u0fff]/;
const DEVANAGARI = /[\u0900-\u097f]/;

const languagesOf = (query: string): readonly LexiconLanguage[] => {
  if (TIBETAN.test(query)) return ['bo'];
  if (DEVANAGARI.test(query)) return ['sa'];
  return LEXICON_LANGUAGES;
};

/** Beyond this many syllables, a query is only spelled one way throughout. */
const MAX_COMBINED = 3;

/** Some dictionaries write `gyo` for `g.yo`, which is properly another word. */
const tibetanSpellings = (word: string): string[] => {
  const [first, ...rest] = word.split(/(?<=(?:^|\s)g)\.?(?=y)/);
  const dotted: ((syllable: number) => boolean)[] =
    rest.length <= MAX_COMBINED
      ? Array.from(
          { length: 2 ** rest.length },
          (_, choice) => (i) => Boolean(choice & (1 << i)),
        )
      : [() => false, () => true];
  return dotted.map((hasDot) =>
    rest.reduce(
      (spelling, part, i) => spelling + (hasDot(i) ? '.' : '') + part,
      first,
    ),
  );
};

/** Dictionaries differ in whether they print a word's nominative ending. */
const sanskritSpellings = (word: string): string[] => {
  const stem = word.replace(/ḥ$/, '').replace(/a[mṃ]$/, 'a');
  if (!stem) return [];
  const endings = stem.endsWith('a') ? ['', 'ḥ', 'm', 'ṃ'] : ['', 'ḥ'];
  return endings.map((ending) => stem + ending);
};

const readings: Record<
  LexiconLanguage,
  {
    normalize: (query: string) => string;
    spellings: (word: string) => string[];
  }
> = {
  bo: { normalize: normalizeTibetan, spellings: tibetanSpellings },
  // Reads IAST too, and the import normalizes marked equivalents the same way
  // whichever language they are in.
  sa: {
    normalize: (query) => normalizeHeadword(query, 'devanagari'),
    spellings: sanskritSpellings,
  },
  en: {
    normalize: (query) => normalizeHeadword(query, 'devanagari'),
    spellings: () => [],
  },
};

/**
 * The forms to look a query up by, one for each language it may be in. The
 * script decides the languages when `language` isn't given.
 */
export const queryForms = (
  query: string,
  language?: LexiconLanguage,
): QueryForms[] =>
  (language ? [language] : languagesOf(query)).map((language) => {
    const { normalize, spellings } = readings[language];
    const exact = normalize(query);
    const variants = spellings(exact).filter((form) => form !== exact);
    return { language, exact, variants };
  });

/** The first string, in code point order, after every string that starts with `prefix`. */
export const afterPrefix = (prefix: string): string => {
  const points = [...prefix];
  const last = points.pop()?.codePointAt(0) ?? 0;
  // Surrogates aren't characters, so U+E000 follows U+D7FF.
  const next = last === 0xd7ff ? 0xe000 : last + 1;
  return points.join('') + String.fromCodePoint(next);
};
