/**
 * Sanskrit to IAST from the spellings our dictionaries use. Each function
 * returns only what the spelling says: `normalizeSanskrit` makes the result
 * comparable.
 */

const CONSONANTS = new Map(
  Object.entries({
    क: 'k',
    ख: 'kh',
    ग: 'g',
    घ: 'gh',
    ङ: 'ṅ',
    च: 'c',
    छ: 'ch',
    ज: 'j',
    झ: 'jh',
    ञ: 'ñ',
    ट: 'ṭ',
    ठ: 'ṭh',
    ड: 'ḍ',
    ढ: 'ḍh',
    ण: 'ṇ',
    त: 't',
    थ: 'th',
    द: 'd',
    ध: 'dh',
    न: 'n',
    प: 'p',
    फ: 'ph',
    ब: 'b',
    भ: 'bh',
    म: 'm',
    य: 'y',
    र: 'r',
    ल: 'l',
    व: 'v',
    ळ: 'ḻ',
    श: 'ś',
    ष: 'ṣ',
    स: 's',
    ह: 'h',
  }),
);

const VOWEL_SIGNS = new Map(
  Object.entries({
    'ा': 'ā',
    'ि': 'i',
    'ी': 'ī',
    'ु': 'u',
    'ू': 'ū',
    'ृ': 'ṛ',
    'ॄ': 'ṝ',
    'ॢ': 'ḷ',
    'ॣ': 'ḹ',
    'े': 'e',
    'ै': 'ai',
    'ो': 'o',
    'ौ': 'au',
  }),
);

const OTHER_SIGNS = new Map(
  Object.entries({
    अ: 'a',
    आ: 'ā',
    इ: 'i',
    ई: 'ī',
    उ: 'u',
    ऊ: 'ū',
    ऋ: 'ṛ',
    ॠ: 'ṝ',
    ऌ: 'ḷ',
    ॡ: 'ḹ',
    ए: 'e',
    ऐ: 'ai',
    ओ: 'o',
    औ: 'au',
    'ं': 'ṃ',
    'ः': 'ḥ',
    'ँ': 'm\u0310',
    ऽ: "'",
  }),
);

const VIRAMA = '\u094d';
/** Signs IAST has no letter for: the nukta and the zero-width joiners. */
const SILENT = /[\u093c\u200c\u200d]/g;

/** Devanagari as IAST. Other characters stay as they are. */
export const devanagariToIast = (text: string): string => {
  let out = '';
  // A consonant carries an `a` until a vowel sign or virama takes it away.
  let inherent = false;
  const letters = text.normalize('NFD').replace(SILENT, '');
  for (const char of letters) {
    const sign = VOWEL_SIGNS.get(char);
    // Om inside a word is written over the consonant before it: धॐ is dhoṃ.
    if (inherent && !sign && char !== VIRAMA && char !== 'ॐ') out += 'a';
    const consonant = CONSONANTS.get(char);
    inherent = consonant !== undefined;
    if (char === VIRAMA) continue;
    if (char === 'ॐ') out += 'oṃ';
    else out += consonant ?? sign ?? OTHER_SIGNS.get(char) ?? char;
  }
  return (inherent ? out + 'a' : out).normalize('NFC');
};

/** A function replacing each token with its letter, longest token first. */
const tokenReplacer = (letters: Record<string, string>) => {
  const tokens = Object.keys(letters)
    .sort((a, b) => b.length - a.length)
    .map((token) => token.replace(/[.~]/g, '\\$&'));
  const pattern = new RegExp(tokens.join('|'), 'g');
  return (text: string) => text.replace(pattern, (token) => letters[token]);
};

/** Harvard-Kyoto as IAST: `dhAraNI` is `dhāraṇī`. */
export const harvardKyotoToIast = tokenReplacer({
  A: 'ā',
  I: 'ī',
  U: 'ū',
  R: 'ṛ',
  RR: 'ṝ',
  lR: 'ḷ',
  lRR: 'ḹ',
  M: 'ṃ',
  H: 'ḥ',
  G: 'ṅ',
  J: 'ñ',
  T: 'ṭ',
  D: 'ḍ',
  N: 'ṇ',
  z: 'ś',
  S: 'ṣ',
});

/** Apte's ASCII spelling as IAST: `chakram` is `cakram`. */
const apteLetters = tokenReplacer({
  aa: 'ā',
  ii: 'ī',
  uu: 'ū',
  Rii: 'ṝ',
  R: 'ṛ',
  L: 'ḷ',
  ch: 'c',
  Ch: 'ch',
  GY: 'jñ',
  x: 'kṣ',
  sh: 'ś',
  Sh: 'ṣ',
  M: 'ṃ',
  H: 'ḥ',
  T: 'ṭ',
  D: 'ḍ',
  N: 'ṇ',
});
export const apteToIast = (text: string) =>
  apteLetters(text)
    .replace(/ṇ(?=[kg])/g, 'ṅ')
    .replace(/n(?=[cj])/g, 'ñ');

/** Velthuis, as Monier-Williams' lookup keys use it, with `z` and `f`. */
const VELTHUIS = {
  aa: 'ā',
  ii: 'ī',
  uu: 'ū',
  '.rr': 'ṝ',
  '.r': 'ṛ',
  '.lr': 'ḹ',
  '.l': 'ḷ',
  '.m': 'ṃ',
  '.h': 'ḥ',
  '.t': 'ṭ',
  '.d': 'ḍ',
  '.n': 'ṇ',
  '.s': 'ṣ',
  '~n': 'ñ',
  z: 'ś',
  f: 'ṅ',
};
const velthuisToIast = tokenReplacer(VELTHUIS);

const HOMONYM_NUMBER = /f?\d+$/;

/**
 * A Monier-Williams lookup key as IAST, without its tags (`H_`, `_pr`) and
 * homonym number. Some keys can be read two ways: `aaa` is `āa` or `aā`,
 * `.rraa` is `ṝaa` or `ṛrā`, and `_` opens a tag or marks a hiatus, as in
 * `pra_uga`. The entry's own headword settles those.
 */
export const monierWilliamsKeyToIast = (key: string, headword: string) => {
  const word = key.replace(/^[A-Z]_/, '').replace(/\^/g, '');
  const bare = word.replace(/_.*$/, '').replace(HOMONYM_NUMBER, '');
  const readings = [
    [bare],
    bare.split(/(?<=a)(?=aa)|(?<=\.r)(?=raa)/),
    word.replace(HOMONYM_NUMBER, '').split('_'),
  ].map((parts) => parts.map(velthuisToIast).join(''));
  return readings.find((reading) => reading === headword) ?? readings[0];
};
