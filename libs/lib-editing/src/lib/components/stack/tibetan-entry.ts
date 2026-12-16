import {
  detectScript,
  fromEwtsWithWarnings,
  toEwts,
  toEwtsWithWarnings,
} from '@eightyfourthousand/lib-tibetan';

/** A Tibetan name as typed, in script or Wylie, read into both. */
export type TibetanEntry = {
  /** What the editor typed. */
  typed: 'script' | 'wylie';
  /** The name's Wylie, as stored in `content`. */
  wylie: string;
  /** Its Tibetan script, as stored in `content_transformed`. */
  script: string;
  /** What to check about the conversion, either way. */
  warnings: string[];
  /** Why typed Wylie can't be saved: it has no script that reads back as it. */
  refusal: string | null;
};

const LATIN = /\p{Script=Latin}/u;

/**
 * A warning for Wylie whose capital consonants spell Sanskrit letters (Sh is
 * ཥ) where the lower case is a Tibetan one. Capital vowels and M are left be.
 */
const capitals = (text: string, script: string): string[] => {
  const lower = text.replace(/[TDNS]/g, (c) => c.toLowerCase());
  if (lower === text) return [];
  const read = fromEwtsWithWarnings(lower, { finalShad: 'add' });
  return read.warnings.length || read.tibetan === script
    ? []
    : [
        `Capital letters in Wylie spell other letters: this is ${script}; in lower case it would be ${read.tibetan}.`,
      ];
};

/**
 * Reads a Tibetan name typed as script or as Wylie. Script gets its Wylie
 * generated, with warnings to check, and is refused if it mixes in Latin
 * letters. Wylie gets its script, ending in a shad as stored names do, and is
 * refused unless that script reads back as the same Wylie; capitals that
 * spell other letters are warned about.
 */
export const readTibetan = (text: string): TibetanEntry => {
  if (detectScript(text) === 'unicode') {
    const { ewts, warnings } = toEwtsWithWarnings(text, { finalShad: 'drop' });
    return {
      typed: 'script',
      wylie: ewts.replace(/\s+/g, ' ').trim(),
      script: text,
      warnings,
      refusal: LATIN.test(text)
        ? 'Enter the name in Tibetan script or in Wylie, not both.'
        : null,
    };
  }
  const { tibetan, warnings } = fromEwtsWithWarnings(text, {
    finalShad: 'add',
  });
  return {
    typed: 'wylie',
    // The house form: curly a-chung, single spaces.
    wylie: warnings.length ? text : toEwts(tibetan, { finalShad: 'drop' }),
    script: tibetan,
    warnings: warnings.length ? [] : capitals(text, tibetan),
    refusal: warnings.length
      ? `${warnings.join(' ')} Correct the Wylie, or enter the Tibetan script.`
      : null,
  };
};
