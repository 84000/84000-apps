import type { ComparisonCell, ComparisonItem } from './comparison-set';
import type { TextChanges } from './ScriptText';
import { textDifferences } from './text-differences';
import type { CellText } from './use-folio-texts';

/** An item's differences: identical, or the changes to show in each of the two columns. */
export type ItemDifferences =
  | { identical: true }
  | { identical: false; changes: Record<string, TextChanges> };

/**
 * The differences between an item's two `diff` cells, when both hold text
 * (sent, or loaded from a folio); `undefined` otherwise.
 */
export function itemDifferences(
  diff: [string, string] | undefined,
  item: ComparisonItem,
  textOf: (cell?: ComparisonCell) => CellText | undefined,
): ItemDifferences | undefined {
  if (!diff) return undefined;
  const [a, b] = diff;
  const textA = textOf(item.cells[a]);
  const textB = textOf(item.cells[b]);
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
