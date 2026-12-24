import { otherReading } from '@eightyfourthousand/lib-tibetan';
import { tibetanSpellings } from './query-forms';

/** A normalized headword or lookup key, and the entry it leads to. */
export type DictionaryForm = {
  position: number;
  form: string;
  /** The lookup key as the dictionary has it. Not given for a headword. */
  key?: string;
};

/** How a term reached an entry, best first. */
export const TERM_MATCHES = [
  'as-written',
  'spelling-variant',
  'particle-removed',
] as const;
export type TermMatchKind = (typeof TERM_MATCHES)[number];

/** A syllable or a compound of them, as written and as compared. */
export type Written = {
  /** Normalized: straight apostrophes, no closing shad. */
  wylie: string;
  /** Tibetan script, with no closing tsheg or shad. */
  tibetan: string;
};

/** One entry that a term leads to. */
export type TermMatch = Written & {
  match: TermMatchKind;
  position: number;
  key?: string;
};

/** What a term finds in each dictionary that has it, by slug. */
export type Found = ReadonlyMap<string, readonly TermMatch[]>;

const NOTHING: Found = new Map();

/**
 * Reduces a syllable to letters that all its spellings share, so that the
 * lookup's spelling rules can be tried on the few forms that agree on them:
 * `g.yo` and `gyo`, `pad+ma` and `pad ma`, `dgas` and `dags`.
 */
const foldSyllable = (syllable: string): string => {
  const other = otherReading(syllable);
  const reading = other && other < syllable ? other : syllable;
  return reading.replace(/[+.]/g, '');
};

/** The attached particles, and how many letters of script each takes. */
const PARTICLES: readonly [RegExp, number][] = [
  [/'(?:i|o|am|ang)$/, 2],
  [/(?<=[aeiouAIU])[sr]$/, 1],
];

/**
 * What a syllable may be once its attached particle is off: `dpa` and `dpa'`
 * for `dpa'i`, `dpas` and `dpar`. Empty when it can't carry one. `fromScript`
 * says that its Wylie was read from script, which may leave a second reading.
 */
export const plainSyllables = (
  { wylie, tibetan }: Written,
  fromScript: boolean,
): Written[] => {
  // The script of `mnga'` with an `s` is first read as `mangs`.
  const other = fromScript ? otherReading(wylie) : undefined;
  for (const reading of other ? [wylie, other] : [wylie]) {
    for (const [particle, letters] of PARTICLES) {
      const bare = reading.replace(particle, '');
      if (!bare || bare === reading) continue;
      const script = tibetan.slice(0, -letters);
      return [
        { wylie: bare, tibetan: script },
        { wylie: `${bare}'`, tibetan: `${script}འ` },
      ];
    }
  }
  return [];
};

/** Syllables read so far, with the letters their spellings share. */
export type Phrase = Written & { fold: string };

export const EMPTY_PHRASE: Phrase = { wylie: '', tibetan: '', fold: '' };

/** The headwords and lookup keys of several Tibetan dictionaries. */
export class TermIndex {
  /** Null where a longer form goes on but none ends. */
  private readonly forms = new Map<
    string,
    (DictionaryForm & { slug: string })[] | null
  >();
  private readonly folds = new Map<string, string>();

  constructor(dictionaries: ReadonlyMap<string, readonly DictionaryForm[]>) {
    for (const [slug, forms] of dictionaries) {
      for (const form of forms) {
        let fold = '';
        for (const syllable of form.form.split(' ')) {
          if (fold && !this.forms.has(fold)) this.forms.set(fold, null);
          fold += this.fold(syllable);
        }
        const sharing = this.forms.get(fold);
        if (sharing) sharing.push({ ...form, slug });
        else this.forms.set(fold, [{ ...form, slug }]);
      }
    }
  }

  private fold(syllable: string): string {
    let fold = this.folds.get(syllable);
    if (fold === undefined) {
      fold = foldSyllable(syllable);
      this.folds.set(syllable, fold);
    }
    return fold;
  }

  extend(phrase: Phrase, { wylie, tibetan }: Written): Phrase {
    const first = !phrase.wylie;
    return {
      wylie: first ? wylie : `${phrase.wylie} ${wylie}`,
      tibetan: first ? tibetan : `${phrase.tibetan}་${tibetan}`,
      fold: phrase.fold + this.fold(wylie),
    };
  }

  /** Whether any form may go on from here. */
  continues(phrase: Phrase): boolean {
    return this.forms.has(phrase.fold);
  }

  /**
   * The entries a phrase leads to as it is written, spelling variants included.
   * `fromScript` says that its Wylie was read from script.
   */
  find(phrase: Phrase, fromScript: boolean, plain = false): Found {
    const forms = this.forms.get(phrase.fold);
    if (!forms) return NOTHING;
    const { wylie, tibetan } = phrase;
    const spellings = new Set(tibetanSpellings(wylie, fromScript));
    const found = new Map<string, TermMatch[]>();
    for (const { slug, form, position, key } of forms) {
      if (form !== wylie && !spellings.has(form)) continue;
      const written = form === wylie ? 'as-written' : 'spelling-variant';
      const matches = found.get(slug) ?? [];
      found.set(slug, matches);
      matches.push({
        wylie,
        tibetan,
        match: plain ? 'particle-removed' : written,
        position,
        ...(key === undefined ? {} : { key }),
      });
    }
    return found;
  }

  /**
   * The entries of `start` with one more syllable: as it is written or, in a
   * dictionary that doesn't have it so, without the syllable's particle.
   */
  findCompound(start: Phrase, last: Written, fromScript: boolean): Found {
    const found = new Map(this.find(this.extend(start, last), fromScript));
    const written = new Set(found.keys());
    for (const syllable of plainSyllables(last, fromScript)) {
      const plain = this.find(this.extend(start, syllable), fromScript, true);
      for (const [slug, matches] of plain) {
        if (written.has(slug)) continue;
        found.set(slug, [...(found.get(slug) ?? []), ...matches]);
      }
    }
    return found;
  }
}
