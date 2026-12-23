import { detectScript, toEwts } from '@eightyfourthousand/lib-tibetan';
import { removeSoftHyphens } from '@eightyfourthousand/lib-utils/string';
import {
  apteToIast,
  devanagariToIast,
  harvardKyotoToIast,
  monierWilliamsKeyToIast,
} from './transliterate';

export const HEADWORD_SPELLINGS = [
  'wylie',
  'iast',
  'devanagari',
  'apte',
  'harvard-kyoto',
] as const;
export type HeadwordSpelling = (typeof HEADWORD_SPELLINGS)[number];

export const KEY_SPELLINGS = [
  ...HEADWORD_SPELLINGS,
  'monier-williams-keys',
] as const;
export type KeySpelling = (typeof KEY_SPELLINGS)[number];

const collapse = (text: string) => text.replace(/\s+/g, ' ').trim();

/**
 * Tibetan as a lookup matches it: Wylie with no trailing tsheg or shad and an
 * ASCII apostrophe for the a-chung. Lokesh Chandra's marks of doubt and homonym
 * numbers (`'bras bu2`) are dropped. Capitals stay, since Wylie uses them for
 * other letters.
 */
export const normalizeTibetan = (text: string): string => {
  const composed = text.normalize('NFC').trim();
  const wylie =
    detectScript(composed) === 'ewts'
      ? composed
      : toEwts(composed, { finalShad: 'drop' });
  const word = collapse(wylie.replace(/[‘’]/g, "'"));
  const bare = word
    .replace(/\?\?|!!/g, '')
    .replace(/[\s/|_*•་།]+$/, '')
    .replace(/(?<=[a-z])\d+$/, '');
  return collapse(bare) || word;
};

/**
 * IAST as a lookup matches it: lower case, composed, with one form of
 * anusvāra. Hyphens, homonym digits, brackets and marks of doubt are dropped.
 */
export const normalizeSanskrit = (iast: string): string => {
  const composed = removeSoftHyphens(iast).normalize('NFC').toLowerCase();
  const word = collapse(
    composed
      .replace(/ṁ/g, 'ṃ')
      // Lokesh Chandra writes the avagraha as `&`: `vande&haṃ`.
      .replace(/&/g, "'")
      .replace(/[-‐‑–]\s*/g, '')
      .replace(/[\d?!*°√+=~$#%|()[\]{}"“”<>]/g, ''),
  ).replace(/^[\s.,;:]+|[\s.,;:]+$/g, '');
  return word || collapse(composed);
};

/** The Devanagari word a definition opens with. */
const openingDevanagari = (text: string) =>
  /^\s*((?:[\u0900-\u097f-]|\u200c|\u200d)+)/.exec(text)?.[1];

/**
 * A headword as a lookup matches it. Apte's ASCII spelling can't tell some
 * letters apart, so its headwords are read from the Devanagari that opens the
 * definition.
 */
export const normalizeHeadword = (
  headword: string,
  spelling: HeadwordSpelling,
  definitionText = '',
): string => {
  switch (spelling) {
    case 'wylie':
      return normalizeTibetan(headword);
    case 'iast':
      return normalizeSanskrit(headword);
    case 'devanagari':
      return normalizeSanskrit(devanagariToIast(headword));
    case 'harvard-kyoto':
      return normalizeSanskrit(harvardKyotoToIast(headword));
    case 'apte': {
      const devanagari = openingDevanagari(definitionText);
      return normalizeSanskrit(
        devanagari ? devanagariToIast(devanagari) : apteToIast(headword),
      );
    }
  }
};

/** A lookup key as a lookup matches it, given its entry's normalized headword. */
export const normalizeKey = (
  key: string,
  spelling: KeySpelling,
  headwordNormalized: string,
): string => {
  if (spelling === 'monier-williams-keys') {
    return normalizeSanskrit(monierWilliamsKeyToIast(key, headwordNormalized));
  }
  return normalizeHeadword(key, spelling);
};
