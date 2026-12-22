import { hasToh, incrementLabel, labelDepth, seriesPrefix } from './labels';
import type { PassageMeta } from './types';

/** A label's number in its series: `43` in `1.1.43`. */
export const numberOf = (label: string) =>
  label.slice(label.lastIndexOf('.') + 1);

/** What restoring labels reads of a passage. */
export type RestoreRow = Pick<PassageMeta, 'label' | 'ownNumber' | 'toh'>;

/**
 * The labels after an unsaved passage left position `at`, returning only the
 * ones that change.
 *
 * Adding it pushed the passages after it down. This puts them back to their
 * own numbers rather than closing the series up: a save writes nothing for a
 * passage the server never had, so a stored gap closed here would only look
 * fixed. Passages pushed down by another unsaved passage stay pushed, up to
 * the first gap that takes up the shift. Child passages follow their parent.
 */
export const restoreLabelsFrom = (
  rows: RestoreRow[],
  at: number,
  removedLabel: string,
): Map<number, string> => {
  const changed = new Map<number, string>();
  const depth = labelDepth(removedLabel);
  if (!depth) return changed;
  const prefix = seriesPrefix(removedLabel);

  let expected = removedLabel;
  // Whether a passage before this point pushes the ones after it.
  let pushing = false;
  // The last passage of the series, relabelled from `from` to `to`.
  let previous: { from: string; to: string; toh: boolean } | undefined;

  for (let i = at - 1; i >= 0; i--) {
    const { label, ownNumber, toh } = rows[i];
    if (!label || labelDepth(label) > depth) continue;
    if (labelDepth(label) === depth && label.startsWith(prefix)) {
      expected = incrementLabel(label);
      pushing = ownNumber !== numberOf(label);
      previous = { from: label, to: label, toh: hasToh(toh) };
    }
    break;
  }

  for (let i = at; i < rows.length; i++) {
    const { label, ownNumber, toh } = rows[i];
    if (!label) continue;
    if (labelDepth(label) < depth) break;
    if (labelDepth(label) > depth) {
      if (previous && label.startsWith(`${previous.from}.`)) {
        const to = `${previous.to}${label.slice(previous.from.length)}`;
        if (to !== label) changed.set(i, to);
      }
      continue;
    }
    if (!label.startsWith(prefix)) break;

    let to = expected;
    if (previous && label === previous.from && previous.toh && hasToh(toh)) {
      // A per-Toh variant shares the number of the one before it.
      to = previous.to;
    } else {
      const settled =
        !!ownNumber && (!pushing || ownNumber === numberOf(expected));
      if (settled) to = `${prefix}${ownNumber}`;
      pushing = !settled;
      // Already at its own number, so everything after it is too.
      if (settled && to === label) break;
      expected = incrementLabel(to);
    }
    if (to !== label) changed.set(i, to);
    previous = { from: label, to, toh: hasToh(toh) };
  }
  return changed;
};
