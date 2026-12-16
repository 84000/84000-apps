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
  /** What to check about Wylie generated from script. */
  warnings: string[];
  /** Why typed Wylie can't be saved: it has no script that reads back as it. */
  refusal: string | null;
};

/**
 * Reads a Tibetan name typed as script or as Wylie. Script gets its Wylie
 * generated, with warnings to check. Wylie gets its script, ending in a shad
 * as stored names do, and is refused unless that script reads back as the
 * same Wylie.
 */
export const readTibetan = (text: string): TibetanEntry => {
  if (detectScript(text) === 'unicode') {
    const { ewts, warnings } = toEwtsWithWarnings(text, { finalShad: 'drop' });
    return {
      typed: 'script',
      wylie: ewts,
      script: text,
      warnings,
      refusal: null,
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
    warnings: [],
    refusal: warnings.length
      ? `${warnings.join(' ')} Correct the Wylie, or enter the Tibetan script.`
      : null,
  };
};
