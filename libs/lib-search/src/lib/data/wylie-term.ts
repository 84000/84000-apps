import { detectScript, toEwts } from '@eightyfourthousand/lib-tibetan';

/**
 * The Wylie for a query typed in Tibetan script, which the draft search also
 * tries against glossary entries, since their Tibetan names are stored as
 * Wylie. Trailing tshegs and shads are dropped first, so they make no
 * difference. A regex is a pattern rather than text, so it is not converted.
 */
export const wylieSearchTerm = (
  text: string,
  useRegex = false,
): string | undefined => {
  if (useRegex || detectScript(text) !== 'unicode') return undefined;
  const wylie = toEwts(text.trim(), { finalShad: 'drop' }).trim();
  return wylie || undefined;
};
