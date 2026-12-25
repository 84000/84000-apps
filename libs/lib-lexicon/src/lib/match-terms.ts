import {
  detectScript,
  fromEwts,
  tibetanSyllables,
} from '@eightyfourthousand/lib-tibetan';
import { queryForms } from './query-forms';
import {
  EMPTY_PHRASE,
  type Found,
  type Phrase,
  type TermIndex,
  type TermMatch,
  type Written,
} from './term-index';

/** Stands between two syllables that no compound joins. */
const BREAK = -1;

/**
 * Whether a compound can continue between two syllables: over a tsheg or the
 * end of a line, but not over a shad, a space or any other mark.
 */
const joins = (between: string): boolean =>
  /^[་༌]*$/.test(between.replace(/\s*[\r\n]\s*/g, ''));

/** A text's syllables, each distinct one once, and where it breaks. */
const readSyllables = (parts: Iterable<string | null>) => {
  const syllables: Written[] = [];
  const known = new Map<string, number>();
  const text: number[] = [];
  let before = '';
  for (const part of parts) {
    // Nothing recorded, so what stood here is not known.
    if (!part?.trim()) {
      text.push(BREAK);
      continue;
    }
    let end = 0;
    for (const syllable of tibetanSyllables(part, 'unicode')) {
      if (!joins(before + part.slice(end, syllable.start))) text.push(BREAK);
      before = '';
      end = syllable.end;
      const tibetan = part.slice(syllable.start, end);
      let id = known.get(tibetan);
      if (id === undefined) {
        id = syllables.push({ wylie: syllable.ewts, tibetan }) - 1;
        known.set(tibetan, id);
      }
      text.push(id);
    }
    // The end of a part is the end of a line.
    before += `${part.slice(end)}\n`;
  }
  return { syllables, text };
};

type Step = {
  /** Undefined when no dictionary has anything longer. */
  next?: number;
  found?: Found;
};

/**
 * What a text in Tibetan script finds in each dictionary, by slug. The text is
 * read from left to right once for each: at every syllable, the longest
 * compound that dictionary has is taken, and reading goes on after it. `parts`
 * are lines or folio sides, in order, and a compound can run from one into the
 * next, but not past an empty one. What a compound finds is listed once, however often it occurs.
 */
export const matchText = (
  index: TermIndex,
  slugs: readonly string[],
  parts: Iterable<string | null>,
): Map<string, TermMatch[]> => {
  const { syllables, text } = readSyllables(parts);
  const phrases: Phrase[] = [EMPTY_PHRASE];
  // The canon repeats itself, so each phrase is looked up once.
  const steps = new Map<number, Step>();
  const step = (from: number, syllable: number): Step => {
    const at = from * syllables.length + syllable;
    const known = steps.get(at);
    if (known) return known;
    const last = syllables[syllable];
    const phrase = index.extend(phrases[from], last);
    const taken: Step = {};
    if (index.continues(phrase)) taken.next = phrases.push(phrase) - 1;
    if (from > 0) {
      const found = index.findCompound(phrases[from], last, true);
      if (found.size > 0) taken.found = found;
    }
    steps.set(at, taken);
    return taken;
  };

  const matched = new Map(
    slugs.map((slug) => [slug, new Set<readonly TermMatch[]>()]),
  );
  /** Where each dictionary's reading goes on. */
  const resume = new Map(slugs.map((slug) => [slug, 0]));
  for (let start = 0; start < text.length; start += 1) {
    const reading = slugs.filter((slug) => (resume.get(slug) ?? 0) <= start);
    if (text[start] === BREAK || reading.length === 0) continue;
    const longest = new Map<
      string,
      { matches: readonly TermMatch[]; end: number }
    >();
    let phrase: number | undefined = 0;
    for (
      let at = start;
      phrase !== undefined && at < text.length && text[at] !== BREAK;
      at += 1
    ) {
      const { next, found }: Step = step(phrase, text[at]);
      for (const [slug, matches] of found ?? []) {
        longest.set(slug, { matches, end: at + 1 });
      }
      phrase = next;
    }
    for (const slug of reading) {
      const compound = longest.get(slug);
      if (!compound) continue;
      matched.get(slug)?.add(compound.matches);
      resume.set(slug, compound.end);
    }
  }
  return new Map(
    [...matched].map(([slug, found]) => [slug, [...found].flat()]),
  );
};

/**
 * What a name finds in each dictionary, by slug, read whole. A single syllable
 * keeps its particle. `name` is in Tibetan script or Wylie.
 */
export const matchName = (index: TermIndex, name: string): Found => {
  const fromScript = detectScript(name) === 'unicode';
  const [{ exact }] = queryForms(name, 'bo');
  const scripts = fromScript
    ? tibetanSyllables(name, 'unicode').map(({ start, end }) =>
        name.slice(start, end),
      )
    : [];
  const words = exact.split(' ');
  const syllables = words.map((wylie, i) => ({
    wylie,
    tibetan:
      scripts.length === words.length
        ? scripts[i]
        : fromEwts(wylie).replace(/[་།\s]+$/, ''),
  }));
  const last = syllables.pop();
  if (!last?.wylie) return new Map();
  const start = syllables.reduce<Phrase>(
    (phrase, syllable) => index.extend(phrase, syllable),
    EMPTY_PHRASE,
  );
  return syllables.length > 0
    ? index.findCompound(start, last, fromScript)
    : index.find(index.extend(EMPTY_PHRASE, last), fromScript);
};
