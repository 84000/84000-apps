import { otherReading } from '@eightyfourthousand/lib-tibetan';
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

/**
 * The most syllables whose two spellings are tried in every combination. Beyond
 * it, a query is spelled one way throughout.
 */
const MAX_COMBINED = 3;

/** The ways to spell a syllable that may differ between dictionaries. */
const syllableSpellings = (syllable: string, fromScript: boolean): string[] => {
  // Some dictionaries write `gyo` for `g.yo`, which is properly another word.
  const [, rest] = /^g\.?(y.*)$/.exec(syllable) ?? [];
  if (rest) return [`g${rest}`, `g.${rest}`];
  const other = fromScript ? otherReading(syllable) : undefined;
  return other ? [syllable, other] : [syllable];
};

const combined = (syllables: string[][]): string[] => {
  const open = syllables.filter((spellings) => spellings.length > 1).length;
  if (open > MAX_COMBINED) {
    return [0, 1].map((way) =>
      syllables.map((spellings) => spellings[way] ?? spellings[0]).join(' '),
    );
  }
  return syllables
    .reduce(
      (phrases, spellings) =>
        phrases.flatMap((phrase) =>
          spellings.map((spelling) => [...phrase, spelling]),
        ),
      [[]] as string[][],
    )
    .map((phrase) => phrase.join(' '));
};

/** Joins an aspirate, which is one letter: `d+h`, but not the `ng+h` of `sing+ha`. */
const joinAspirates = (word: string) =>
  word.replace(/(?<=[kgcjtTdDpbz])(?<!ng)\+(?=h)/g, '');

/**
 * Dictionaries write the stack in `pad+ma` as `padma` or, breaking it after the
 * consonant that closes the vowel, `pad ma`: `tan+t+ra` is `tan tra`.
 */
const stackSpellings = (word: string): string[] => [
  word,
  word.replaceAll('+', ''),
  joinAspirates(word)
    .replace(/([aeiou][^\s+aeiou]*)\+/gi, '$1 ')
    .replaceAll('+', ''),
];

/**
 * Every spelling of a normalized Tibetan word that a lookup accepts, the word's
 * own among them. The script leaves some readings open that Wylie settles.
 */
export const tibetanSpellings = (word: string, fromScript: boolean): string[] =>
  combined(
    word.split(' ').map((syllable) => syllableSpellings(syllable, fromScript)),
  ).flatMap((form) => (form.includes('+') ? stackSpellings(form) : [form]));

/** Dictionaries differ in whether they print a word's nominative ending. */
const sanskritSpellings = (word: string): string[] => {
  const stem = word.replace(/ḥ$/, '').replace(/a[mṃ]$/, 'a');
  if (!stem) return [];
  const endings = stem.endsWith('a') ? ['', 'ḥ', 'm', 'ṃ'] : ['', 'ḥ'];
  return endings.map((ending) => stem + ending);
};

/** Shads, opening marks and spaces before a word, in script or Wylie. */
const LEADING_MARKS = /^[\s\u0f01-\u0f14/|;:!@#$%*_]+/;

/** Reads IAST too. No dictionary is stored with a curly apostrophe. */
const normalizeRoman = (query: string) =>
  normalizeHeadword(query.replace(/[‘’]/g, "'"), 'devanagari').replace(
    /^[\s.,;:।॥]+|[\s.,;:।॥]+$/g,
    '',
  );

const readings: Record<
  LexiconLanguage,
  {
    normalize: (query: string) => string;
    spellings: (word: string, fromScript: boolean) => string[];
  }
> = {
  bo: {
    normalize: (query) => normalizeTibetan(query.replace(LEADING_MARKS, '')),
    spellings: tibetanSpellings,
  },
  // The import normalizes marked equivalents the same way whichever language
  // they are in.
  sa: { normalize: normalizeRoman, spellings: sanskritSpellings },
  en: { normalize: normalizeRoman, spellings: () => [] },
};

/**
 * The most room the forms may take in a request's URL, which the API refuses
 * past about 8,000 characters. No stored word needs this much.
 */
const MAX_FORMS_LENGTH = 6_000;

const thatFit = (exact: string, variants: string[]): string[] => {
  let room = MAX_FORMS_LENGTH - encodeURIComponent(exact).length;
  return variants.filter((form) => {
    // The quotes and the comma around it take 9.
    room -= encodeURIComponent(form).length + 9;
    return room >= 0;
  });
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
    const all = new Set(spellings(exact, TIBETAN.test(query)));
    all.delete(exact);
    return { language, exact, variants: thatFit(exact, [...all]) };
  });

/** The first string, in code point order, after every string that starts with `prefix`. */
export const afterPrefix = (prefix: string): string => {
  const points = [...prefix];
  const last = points.pop()?.codePointAt(0) ?? 0;
  // Surrogates aren't characters, so U+E000 follows U+D7FF.
  const next = last === 0xd7ff ? 0xe000 : last + 1;
  return points.join('') + String.fromCodePoint(next);
};
