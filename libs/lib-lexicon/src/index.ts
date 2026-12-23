export {
  EQUIVALENT_PATTERNS,
  TERM_SPELLINGS,
  extractEquivalents,
  isDamaged,
} from './lib/equivalents';
export type {
  Equivalent,
  EquivalentPattern,
  TermSpelling,
} from './lib/equivalents';
export {
  HEADWORD_SPELLINGS,
  KEY_SPELLINGS,
  normalizeHeadword,
  normalizeKey,
  normalizeSanskrit,
  normalizeTibetan,
} from './lib/normalize';
export type { HeadwordSpelling, KeySpelling } from './lib/normalize';
export { plainText } from './lib/plain-text';
export type { DefinitionType } from './lib/plain-text';
export {
  apteToIast,
  devanagariToIast,
  harvardKyotoToIast,
  monierWilliamsKeyToIast,
} from './lib/transliterate';
