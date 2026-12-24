/**
 * Tibetan Unicode to Extended Wylie (EWTS), in the 84000 house profile.
 *
 * Syllables are analysed as the reference EWTS converter (Lib Wylie, and its
 * Python port pyewts) analyses them, so the letters and stacks match what
 * translators already compare against. The house profile
 * (`shared-policies/transliteration`) then fixes what converters disagree on:
 * the a-chung is `’` (U+2019), the space after a shad is a space rather than
 * `_`, and the final shad is kept or dropped as the caller says, since only the
 * caller knows whether the string is a passage or a title, term or name.
 *
 * Pure and dependency-free, so every runtime gives the same string for the
 * same input.
 */

import {
  A_CHUNG,
  CARET_LETTERS,
  FINALS,
  LONG_VOWELS,
  NATIVE_STACKS,
  PREFIXES,
  SECOND_SUFFIXES,
  SUBJOINED,
  SUFFIXES,
  SYMBOLS,
  TOP,
  TSA_PHRU,
  VISARGA,
  VOWELS,
} from './ewts-tables';

/** Whether to keep a final shad (a quoted passage) or drop it (a title, term or name). */
export type FinalShad = 'keep' | 'drop';

export interface EwtsOptions {
  /**
   * `keep` (the default) converts the whole input, final shad included, as
   * for a quoted passage. `drop` removes trailing shads, tshegs and whitespace
   * first, as for a title, term or name quoted on its own.
   */
  finalShad?: FinalShad;
}

export interface EwtsResult {
  /** The input in house-profile EWTS. Characters outside Tibetan pass through. */
  ewts: string;
  /**
   * Things a reader should check against the Unicode: Tibetan characters with
   * no EWTS form, written as `\uXXXX` escapes, ambiguous syllables and
   * malformed sequences.
   */
  warnings: string[];
}

/**
 * Precomposed vowel signs, spelled out so that canonically equivalent Unicode
 * gives the same EWTS. The vocalic r and l become a subjoined letter and
 * `-i`, as in the reference converter.
 */
const DECOMPOSE: Record<string, string> = {
  'ཱི': 'ཱི',
  'ཱུ': 'ཱུ',
  'ྲྀ': 'ྲྀ',
  'ཷ': 'ྲཱྀ',
  'ླྀ': 'ླྀ',
  'ཹ': 'ླཱྀ',
  'ཱྀ': 'ཱྀ',
};
const PRECOMPOSED = /[ཱཱིུ-ཹཱྀ]/gu;

/** What `finalShad: 'drop'` trims: tshegs, shads, the gter tsheg and whitespace. */
const TRAILING_SEPARATORS = /[་-༒༔\s]+$/u;

/**
 * Three bare letters that read both as prefix-root-suffix and as
 * root-suffix-suffix: the index of the root, by spelling.
 */
const AMBIGUOUS_ROOT: Record<string, number> = {
  dgs: 1,
  dms: 1,
  dngs: 0,
  "'gs": 1,
  "'bs": 1,
  mngs: 0,
  mgs: 0,
  bgs: 0,
  dbs: 1,
};

/**
 * The other way to read an EWTS syllable whose script is ambiguous: `dags` for
 * `dgas`, both དགས. `toEwts` always gives the same one of the two. Undefined
 * for any other syllable.
 */
export function otherReading(syllable: string): string | undefined {
  const spelling = syllable.replace('a', '');
  if (!Object.hasOwn(AMBIGUOUS_ROOT, spelling.replace(A_CHUNG, "'"))) {
    return undefined;
  }
  const [first, middle] = [spelling[0], spelling.slice(1, -1)];
  const readings = [`${first}a${middle}s`, `${first}${middle}as`];
  return readings.includes(syllable)
    ? readings.find((reading) => reading !== syllable)
    : undefined;
}

interface Stack {
  /** Letters top to bottom; empty for an a-chen carrying a vowel. */
  cons: string[];
  vowels: string[];
  finals: string[];
  caret: boolean;
  /** The letter, when the stack is one bare letter other than the a-chen. */
  single?: string;
  prefix: boolean;
  suffix: boolean;
  suffix2: boolean;
  dot: boolean;
}

const hex = (cp: number) => cp.toString(16).toUpperCase().padStart(4, '0');

const codePoint = (ch: string) => ch.codePointAt(0) as number;

/** Read one stack starting at a top letter. Returns the stack and the next index. */
function readStack(
  chars: string[],
  start: number,
  warnings: string[],
): [Stack, number] {
  const stack: Stack = {
    cons: [TOP[codePoint(chars[start])]],
    vowels: [],
    finals: [],
    caret: false,
    prefix: false,
    suffix: false,
    suffix2: false,
    dot: false,
  };
  let i = start + 1;
  for (; i < chars.length; i++) {
    const cp = codePoint(chars[i]);
    if (SUBJOINED[cp] !== undefined) {
      if (stack.vowels.length || stack.finals.length) {
        warnings.push(
          `U+${hex(cp)} follows a vowel or final sign; it was read as part of the stack before it.`,
        );
      }
      stack.cons.push(SUBJOINED[cp]);
    } else if (VOWELS[cp] !== undefined) {
      stack.vowels.push(VOWELS[cp]);
    } else if (cp === TSA_PHRU) {
      stack.caret = true;
    } else if (FINALS[cp] !== undefined) {
      stack.finals.push(FINALS[cp]);
    } else {
      break;
    }
  }

  if (stack.cons.length === 1 && stack.cons[0] === 'a' && stack.vowels.length) {
    stack.cons = [];
  }
  const long = stack.vowels.indexOf('A');
  const short = stack.vowels.findIndex((v) => LONG_VOWELS[v]);
  if (long >= 0 && short >= 0) {
    stack.vowels[short] = LONG_VOWELS[stack.vowels[short]];
    stack.vowels.splice(long, 1);
  }
  if (stack.caret && stack.cons.length === 1 && CARET_LETTERS[stack.cons[0]]) {
    stack.cons = [CARET_LETTERS[stack.cons[0]]];
    stack.caret = false;
  }
  if (
    stack.cons.length === 1 &&
    stack.cons[0] !== 'a' &&
    !stack.caret &&
    !stack.vowels.length &&
    !stack.finals.length
  ) {
    stack.single = stack.cons[0];
  }
  return [stack, i];
}

function stackString(stack: Stack): string {
  const joined = stack.cons.join('+');
  let out = NATIVE_STACKS.has(joined) ? stack.cons.join('') : joined;
  if (stack.caret) out += '^';
  if (stack.vowels.length) {
    out += stack.vowels.join('+');
  } else if (
    !stack.prefix &&
    !stack.suffix &&
    !stack.suffix2 &&
    !joined.endsWith('a')
  ) {
    out += 'a';
  }
  out += stack.finals.join('');
  if (stack.dot) out += '.';
  return out;
}

/**
 * One syllable (tsheg-bar): mark its prefix and suffixes so they go without
 * the inherent `a`, then write every stack.
 */
function syllableString(stacks: Stack[], warnings: string[]): string {
  const n = stacks.length;
  const [first, second] = stacks;
  const last = stacks[n - 1];
  const beforeLast = stacks[n - 2];

  if (n > 1 && first.single) {
    first.prefix =
      PREFIXES[first.single]?.has(second.cons.join('+').replace(/\+w/g, '')) ??
      false;
  }
  if (n > 1 && last.single && SUFFIXES.has(last.single)) {
    last.suffix = true;
  }
  if (
    n > 2 &&
    last.single &&
    beforeLast.single &&
    SUFFIXES.has(beforeLast.single) &&
    SECOND_SUFFIXES[last.single]?.has(beforeLast.single)
  ) {
    last.suffix2 = true;
    beforeLast.suffix = true;
  }
  if (n === 2 && first.prefix && last.suffix) {
    first.prefix = false;
  }
  if (n === 3 && first.prefix && second.suffix && last.suffix2) {
    const spelling = stacks.map((s) => s.single).join('');
    let root = AMBIGUOUS_ROOT[spelling];
    if (root === undefined) {
      warnings.push(
        `"${spelling.replace(/'/g, A_CHUNG)}" reads two ways; it was taken as prefix, root and suffix.`,
      );
      root = 1;
    }
    stacks[root].prefix = stacks[root].suffix = false;
    stacks[root + 1].suffix2 = false;
  }
  if (
    first.prefix &&
    NATIVE_STACKS.has(`${first.single}+${second.cons.join('+')}`)
  ) {
    first.dot = true;
  }

  return stacks.map(stackString).join('').replace(/'/g, A_CHUNG);
}

/**
 * Convert Tibetan Unicode to EWTS in the 84000 house profile, reporting
 * anything a reader should check against the Unicode.
 */
export function toEwtsWithWarnings(
  text: string,
  options: EwtsOptions = {},
): EwtsResult {
  const trimmed =
    options.finalShad === 'drop' ? text.replace(TRAILING_SEPARATORS, '') : text;
  const chars = Array.from(trimmed.replace(PRECOMPOSED, (ch) => DECOMPOSE[ch]));
  const warnings: string[] = [];
  const out: string[] = [];

  let i = 0;
  while (i < chars.length) {
    const cp = codePoint(chars[i]);

    if (TOP[cp] !== undefined) {
      const stacks: Stack[] = [];
      while (i < chars.length && TOP[codePoint(chars[i])] !== undefined) {
        const [stack, next] = readStack(chars, i, warnings);
        stacks.push(stack);
        i = next;
        // A visarga closes the syllable.
        if (stack.finals.includes(FINALS[VISARGA])) break;
      }
      const ewts = syllableString(stacks, warnings);
      if (stacks.some((s, n) => n > 0 && s.cons.length === 0)) {
        warnings.push(
          `"${ewts}" has an a-chen carrying a vowel inside the syllable, which EWTS cannot write unambiguously.`,
        );
      }
      out.push(ewts);
      continue;
    }

    if (SYMBOLS[cp] !== undefined) {
      out.push(SYMBOLS[cp]);
    } else if (cp >= 0x0f00 && cp <= 0x0fff) {
      out.push(`\\u${hex(cp)}`);
      warnings.push(
        SUBJOINED[cp] !== undefined ||
          VOWELS[cp] !== undefined ||
          FINALS[cp] !== undefined ||
          cp === TSA_PHRU
          ? `U+${hex(cp)} has no letter to attach to; it was written as \\u${hex(cp)}.`
          : `U+${hex(cp)} has no EWTS form; it was written as \\u${hex(cp)}.`,
      );
    } else if (cp === 0x00a0) {
      out.push(' ');
    } else {
      out.push(chars[i]);
    }
    i++;
  }

  return { ewts: out.join(''), warnings };
}

/** Convert Tibetan Unicode to EWTS in the 84000 house profile. */
export function toEwts(text: string, options: EwtsOptions = {}): string {
  return toEwtsWithWarnings(text, options).ewts;
}
