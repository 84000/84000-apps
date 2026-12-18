import type { TextChanges } from './ScriptText';
import { textDifferences } from './text-differences';
import type { CellText } from './use-folio-texts';

/** An item's differences: identical, or the changes to show in each of the two columns. */
export type ItemDifferences =
  | { identical: true }
  | { identical: false; changes: Record<string, TextChanges> };

/**
 * The differences between an item's two `diff` columns, when both hold text
 * (sent, saved by the user, or loaded from a folio); `undefined` otherwise.
 */
export function itemDifferences(
  diff: [string, string] | undefined,
  textOf: (columnId: string) => CellText | undefined,
): ItemDifferences | undefined {
  if (!diff) return undefined;
  const [a, b] = diff;
  const textA = textOf(a);
  const textB = textOf(b);
  if (textA?.status !== 'text' || textB?.status !== 'text') return undefined;
  const found = textDifferences(textA.text, textB.text);
  if (found.identical) return found;
  return {
    identical: false,
    changes: {
      [a]: { kind: 'removed', ranges: found.removed },
      [b]: { kind: 'added', ranges: found.added },
    },
  };
}
