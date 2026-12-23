import { beforeCitationTerms, TIBETAN_WORD } from './before-citation';
import { normalizeSanskrit } from './normalize';
import { devanagariToIast, harvardKyotoToIast } from './transliterate';

export const EQUIVALENT_PATTERNS = [
  'pipes',
  'whole-definition',
  'term-list',
  'before-citation',
  'after-skt',
] as const;
export type EquivalentPattern = (typeof EQUIVALENT_PATTERNS)[number];

export const TERM_SPELLINGS = ['iast', 'harvard-kyoto'] as const;
export type TermSpelling = (typeof TERM_SPELLINGS)[number];

export type Equivalent = { term: string; termNormalized: string };

/** `prema (preman. premaḥ)` is three terms; `(latā+arka)` is a note on the first. */
const wholeDefinition = (text: string): string[] =>
  text
    .replace(/\[[a-z]\]/g, '')
    .split(/(?<=\s|^)\(([^()]*)\)/)
    .flatMap((part, i) =>
      i % 2 && /[+/]/.test(part) ? [] : part.split(/[.,;\n]/),
    );

/**
 * Text between pipes, where a comma or `=` separates several terms. Double pipes
 * hold the editor's notes, as in `||or||`. An unpaired pipe can pair with the
 * wrong one, so a term with Tibetan in it is dropped.
 */
const betweenPipes = (text: string): string[] =>
  [...text.replace(/\|\|[^|]*\|\|/g, ' ').matchAll(/\|([^|{}]+)\|/g)].flatMap(
    ([, terms]) =>
      terms.split(/[,=]/).filter((term) => !TIBETAN_WORD.test(term)),
  );

/**
 * The words after `Skt.`, up to the next punctuation, or a quoted word before
 * it. In `"wheel master," Skt. chakravartin` the quotation is the English.
 * `[Skt]` says the headword itself is Sanskrit.
 */
const AFTER_SKT =
  /["“]([^"“”,]{2,40})["”] Skt\b|\bSkt\b(?!\])[.:]?[ \t]*([\p{L}\p{M}'’-]+(?: [\p{L}\p{M}'’-]+)*)/gu;

/**
 * What follows `Skt.` in place of a term when the headword is the Sanskrit
 * word, as in `Skt. for {slob dpon}`. Nothing else marks these as English, so
 * they are the ones Rangjung Yeshe has.
 */
const NOT_A_TERM = /^(?:for|fivefold|homage|lit|loving|name|syn)\b/i;

const afterSkt = (text: string): string[] =>
  [...text.matchAll(AFTER_SKT)]
    .map(([, before, after]) => before ?? after.split(/ -|- /)[0])
    .filter((words) => !NOT_A_TERM.test(words))
    .flatMap((words) => words.split(/ (?:and|or) /));

const extract: Record<EquivalentPattern, (text: string) => string[]> = {
  pipes: betweenPipes,
  'whole-definition': wholeDefinition,
  'term-list': (text) => text.split(/[.,;\n]/),
  'before-citation': beforeCitationTerms,
  'after-skt': afterSkt,
};

/** What the Harvard-Kyoto glossary is written with, notation included. */
const GLOSSARY_LETTERS = /^[A-Za-z'^/: -]*$/;

/**
 * A glossary term as IAST. `upa-saM-/hR:upasaMharati` is a root and its form,
 * and only the form is a word. `^` marks a join: before a simple `a`, `i` or `u`
 * it stands for the lengthened vowel (`kul^aGgAra`, `s^upasthita`), otherwise
 * the vowel is written as it sounds (`tath^aiva`, `phal^opabhoga`).
 * A term with damaged characters stays as it is.
 */
const glossaryTerm = (term: string): string | undefined => {
  const form = term.includes(':')
    ? term.slice(term.lastIndexOf(':') + 1)
    : term;
  if (!GLOSSARY_LETTERS.test(form)) return term;
  if (form.includes('/')) return undefined;
  const joined = form
    .replace(/[aA]?\^/g, '^')
    .replace(/\^(?:[iu]|a(?![iu]))/g, (join) => join[1].toUpperCase())
    .replace(/[\^-]/g, '');
  return normalizeSanskrit(harvardKyotoToIast(joined));
};

const normalizeTerm = (term: string, spelling: TermSpelling) => {
  if (spelling === 'harvard-kyoto') return glossaryTerm(term);
  // A few terms hold stray Devanagari, such as `ॐkāraḥ`.
  return normalizeSanskrit(devanagariToIast(term.replace(/\([^()]*\)/g, '')));
};

/** Whether an entry holds characters its spelling can't: the file is damaged there. */
export const isDamaged = (text: string, spelling: TermSpelling): boolean =>
  spelling === 'harvard-kyoto' && !/^[A-Za-z'^/:.,;\s-]*$/.test(text);

/**
 * The terms an entry gives for its headword, each normalized term once.
 * `definitionText` is the plain text, so terms are composed.
 */
export const extractEquivalents = (
  definitionText: string,
  pattern: EquivalentPattern,
  spelling: TermSpelling,
): Equivalent[] => {
  const found = new Map<string, Equivalent>();
  for (const raw of extract[pattern](definitionText)) {
    const term = raw.replace(/\s+/g, ' ').trim();
    const termNormalized = term && normalizeTerm(term, spelling);
    if (!termNormalized || !/\p{L}/u.test(termNormalized)) continue;
    if (!found.has(termNormalized)) {
      found.set(termNormalized, { term, termNormalized });
    }
  }
  return [...found.values()];
};
