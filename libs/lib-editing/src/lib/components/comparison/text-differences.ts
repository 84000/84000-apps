import { diffUnits } from '@eightyfourthousand/design-system/core';
import { tibetanSyllables } from '@eightyfourthousand/lib-tibetan';
import type { TextRange } from './text-ranges';

/** A unit of comparison: a word, a punctuation mark or a Tibetan syllable. */
export type TextUnit = TextRange & { text: string };

/** Tibetan characters that are not letters or tsheg, each a unit of its own. */
const TIBETAN_MARK = /[\u0F00-\u0F0A\u0F0D-\u0F3F\u0FBE-\u0FFF]/gu;

/** Latin and other words, and single punctuation marks. */
const WORD =
  /[\p{L}\p{M}\p{N}]+(?:['’][\p{L}\p{M}\p{N}]+)*|[^\s\p{L}\p{M}\p{N}]/gu;

/**
 * A text's units in order: words for Latin and other scripts, syllables for
 * Tibetan. Spaces, line breaks and the tsheg only separate units.
 */
export function textUnits(text: string): TextUnit[] {
  const unit = (start: number, end: number) => ({
    start,
    end,
    text: text.slice(start, end),
  });
  const tibetan = tibetanSyllables(text, 'unicode').map(({ start, end }) =>
    unit(start, end),
  );
  const marks = [...text.matchAll(TIBETAN_MARK)].map((match) =>
    unit(match.index, match.index + match[0].length),
  );
  // Blank out Tibetan so the word pattern sees only the other scripts.
  const others = text.replace(/[\u0F00-\u0FFF]/gu, ' ');
  const words = [...others.matchAll(WORD)].map((match) =>
    unit(match.index, match.index + match[0].length),
  );
  return [...tibetan, ...marks, ...words].sort((a, b) => a.start - b.start);
}

/** What differs between two texts: ranges removed from `a` and added in `b`. */
export type TextDifferences =
  | { identical: true }
  | { identical: false; removed: TextRange[]; added: TextRange[] };

/** Joins runs of consecutive units into one range each, spaces between included. */
const runs = (units: TextUnit[], changed: number[]): TextRange[] => {
  const ranges: TextRange[] = [];
  let previous = -2;
  for (const index of changed) {
    const { start, end } = units[index];
    const last = ranges[ranges.length - 1];
    if (last && index === previous + 1) last.end = end;
    else ranges.push({ start, end });
    previous = index;
  }
  return ranges;
};

const withoutSpace = (text: string) => text.replace(/\s+/g, '');

/** Recent results, as a view recomputes them on every change of its state. */
const cache = new Map<string, TextDifferences>();
const CACHE_SIZE = 100;

/**
 * The differences between two texts, unit by unit (see {@link textUnits}).
 * Texts are identical when their units match, so spaces, line breaks and
 * tsheg alone are no difference.
 */
export function textDifferences(a: string, b: string): TextDifferences {
  const key = `${a}\u0000${b}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const found = compare(a, b);
  if (cache.size >= CACHE_SIZE) cache.delete(cache.keys().next().value ?? '');
  cache.set(key, found);
  return found;
}

function compare(a: string, b: string): TextDifferences {
  if (withoutSpace(a) === withoutSpace(b)) return { identical: true };
  const unitsA = textUnits(a);
  const unitsB = textUnits(b);
  const parts = diffUnits(
    unitsA.map(({ text }) => text),
    unitsB.map(({ text }) => text),
  );
  const removed: number[] = [];
  const added: number[] = [];
  let [i, j] = [0, 0];
  for (const { type } of parts) {
    if (type === 'removed') removed.push(i++);
    else if (type === 'added') added.push(j++);
    else {
      i++;
      j++;
    }
  }
  if (!removed.length && !added.length) return { identical: true };
  return {
    identical: false,
    removed: runs(unitsA, removed),
    added: runs(unitsB, added),
  };
}
