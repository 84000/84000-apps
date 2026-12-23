import { beforeCitationTerms } from './before-citation';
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

/** Text between pipes, where a comma separates several terms. */
const betweenPipes = (text: string): string[] =>
  [...text.matchAll(/\|([^|{}]+)\|/g)].flatMap(([, terms]) => terms.split(','));

/**
 * The words after `Skt.`, up to the next punctuation, or a quoted word before
 * it. `[Skt]` says the headword itself is Sanskrit, and `Skt. for` introduces
 * an explanation.
 */
const AFTER_SKT =
  /["“]([^"“”]{2,40})["”],? Skt\b|\bSkt\b(?!\])[.:]?[ \t]*["“]?(?!for\b)([\p{L}\p{M}'’-]+(?: [\p{L}\p{M}'’-]+)*)/gu;

const afterSkt = (text: string): string[] =>
  [...text.matchAll(AFTER_SKT)]
    .map(([, before, after]) => before ?? after.split(/ -|- /)[0])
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
 * and only the form is a word. `^` marks a join: before `a` it stands for the
 * lengthened vowel (`kul^aGgAra`), otherwise the vowel is written as it sounds.
 * A term with damaged characters stays as it is.
 */
const glossaryTerm = (term: string): string | undefined => {
  const form = term.includes(':')
    ? term.slice(term.lastIndexOf(':') + 1)
    : term;
  if (!GLOSSARY_LETTERS.test(form)) return term;
  if (form.includes('/')) return undefined;
  const joined = form.replace(/[aA]?\^[aA]/g, 'A').replace(/[\^-]/g, '');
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
