import { hasToh, incrementLabel, labelDepth, seriesPrefix } from './labels';
import { numberOf } from './label-bases';
import type { PassageMeta } from './types';

/** What restoring labels reads of a passage. */
export type RestoreRow = Pick<PassageMeta, 'label' | 'labelBase' | 'toh'>;

/** The label that places a passage in its series, whatever name it was given. */
const slotOf = ({ label, labelBase }: RestoreRow) => labelBase?.slot ?? label;

/**
 * Renumber the series `removed` left, in place. Numbered from its start: each
 * passage takes its own number unless an unsaved one before it pushes it down,
 * which the first gap wide enough takes up. Returns where the series ends.
 */
const renumberSeries = (
  rows: RestoreRow[],
  at: number,
  removed: string,
): number => {
  const depth = labelDepth(removed);
  const prefix = seriesPrefix(removed);
  const leaves = (slot: string) =>
    labelDepth(slot) < depth ||
    (labelDepth(slot) === depth && !slot.startsWith(prefix));

  let start = at;
  for (let i = at - 1; i >= 0; i--) {
    const slot = slotOf(rows[i]);
    if (!slot) continue;
    if (leaves(slot)) break;
    if (labelDepth(slot) === depth) start = i;
  }

  let expected = start < at ? slotOf(rows[start]) : removed;
  let pushing = false;
  // Where each stored passage of the series is now, by its stored label.
  const parents = new Map<string, string>();
  let previous: { from: string; to: string; toh: boolean } | undefined;
  let i = start;
  for (; i < rows.length; i++) {
    const row = rows[i];
    const slot = slotOf(row);
    if (!slot) continue;
    if (leaves(slot)) break;
    if (labelDepth(slot) > depth) {
      // A child passage follows its parent: the one it is stored under, which
      // an unsaved passage may stand between, or else the one before it.
      const parts = row.label.split('.');
      const under = row.labelBase?.stored?.split('.').slice(0, depth).join('.');
      const parent =
        (under && parents.get(under)) ??
        (previous && row.label.startsWith(`${previous.from}.`)
          ? previous.to
          : undefined);
      if (i >= at && parent) {
        rows[i] = {
          ...row,
          label: [parent, ...parts.slice(depth)].join('.'),
        };
      }
      continue;
    }

    let to = expected;
    if (previous && slot === previous.from && previous.toh && hasToh(row.toh)) {
      // A per-Toh variant shares the number of the one before it.
      to = previous.to;
    } else {
      const number = numberOf(row.labelBase?.stored ?? '');
      const own: boolean =
        !!number && (!pushing || number === numberOf(expected));
      if (own) to = `${prefix}${number}`;
      pushing = !own;
      expected = incrementLabel(to);
    }
    if (i >= at) rows[i] = { ...row, label: row.labelBase?.given ?? to };
    if (row.labelBase?.stored) parents.set(row.labelBase.stored, to);
    previous = { from: slot, to, toh: hasToh(row.toh) };
  }
  return i;
};

/**
 * The labels after unsaved passages left, given the passages that stay and,
 * for each that left, the position it was at among them. Returns only the ones
 * that change, by position.
 *
 * Adding a passage pushed the ones after it down. This puts them back to their
 * own numbers rather than closing the series up: a save writes nothing for a
 * passage the server never had, so a stored gap closed here would only look
 * fixed.
 */
export const labelsWithoutUnsaved = (
  staying: RestoreRow[],
  removed: { at: number; row: RestoreRow }[],
): Map<number, string> => {
  const rows = [...staying];
  const left = removed
    .flatMap(({ at, row }) => {
      const slot = slotOf(row);
      const next = rows[at] ? slotOf(rows[at]) : '';
      // The passage after it is a sibling even under another prefix, as when
      // an unsaved passage came between their parent and one of them.
      return labelDepth(next) === labelDepth(slot)
        ? [
            { at, slot },
            { at, slot: next },
          ]
        : [{ at, slot }];
    })
    .filter(({ slot }) => slot)
    // Child series first, by the labels they have before their parents move.
    .sort((a, b) => labelDepth(b.slot) - labelDepth(a.slot) || a.at - b.at);
  const done = new Map<string, number>();
  left.forEach(({ at, slot }) => {
    const series = `${labelDepth(slot)}:${seriesPrefix(slot)}`;
    if (at < (done.get(series) ?? -1)) return;
    done.set(series, renumberSeries(rows, at, slot));
  });
  return new Map(
    rows.flatMap(({ label }, at): [number, string][] =>
      label === staying[at].label ? [] : [[at, label]],
    ),
  );
};
