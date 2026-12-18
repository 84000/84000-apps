/** A span of a text, by UTF-16 offsets. */
export type TextRange = { start: number; end: number };

/** A piece of a text, and the range of the layer it falls in, if any. */
type TextPiece<R extends TextRange> = {
  start: number;
  end: number;
  range?: R;
};

/** Runs of Tibetan script, with the spaces inside a run. */
const TIBETAN_RUN = /[\u0F00-\u0FFF]+(?:\s+[\u0F00-\u0FFF]+)*/gu;

/** Whether a text holds any Tibetan script. */
export const hasTibetan = (text: string) => /[\u0F00-\u0FFF]/u.test(text);

/** The runs of Tibetan-script characters in a text. */
export const tibetanRuns = (text: string): TextRange[] =>
  [...text.matchAll(TIBETAN_RUN)].map((match) => ({
    start: match.index,
    end: match.index + match[0].length,
  }));

/**
 * Every occurrence of each phrase, merged where they overlap. Empty phrases
 * and phrases that do not occur mark nothing.
 */
export const phraseRanges = (text: string, phrases: string[] = []) => {
  const found: TextRange[] = [];
  for (const phrase of phrases) {
    if (!phrase) continue;
    for (
      let at = text.indexOf(phrase);
      at >= 0;
      at = text.indexOf(phrase, at + phrase.length)
    ) {
      found.push({ start: at, end: at + phrase.length });
    }
  }
  found.sort((a, b) => a.start - b.start);
  const merged: TextRange[] = [];
  for (const range of found) {
    const last = merged[merged.length - 1];
    if (last && range.start <= last.end)
      last.end = Math.max(last.end, range.end);
    else merged.push({ ...range });
  }
  return merged;
};

/**
 * Splits `[start, end)` at the edges of sorted, non-overlapping `ranges`,
 * each piece carrying the range it lies in.
 */
export function splitByRanges<R extends TextRange>(
  start: number,
  end: number,
  ranges: R[],
): TextPiece<R>[] {
  const pieces: TextPiece<R>[] = [];
  let at = start;
  for (const range of ranges) {
    const from = Math.max(range.start, start);
    const to = Math.min(range.end, end);
    if (to <= from) continue;
    if (from > at) pieces.push({ start: at, end: from });
    pieces.push({ start: from, end: to, range });
    at = to;
  }
  if (at < end) pieces.push({ start: at, end });
  return pieces;
}
