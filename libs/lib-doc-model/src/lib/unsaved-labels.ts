import { incrementLabel, labelDepth, renumberLabelsFrom } from './labels';
import type { SpineEntry } from './types';

const prefixOf = (label: string) => label.slice(0, label.lastIndexOf('.') + 1);

/**
 * What the labels of `entries` are when nothing but adding the unsaved
 * passages among them has happened since they were stored: each is added to
 * the stored labels in turn, renumbering as adding one does. `shown` has the
 * labels they have now, which say what an unsaved one follows.
 */
const labelsAsAdded = (
  entries: SpineEntry[],
  shown: Map<string, string>,
): Map<string, string> => {
  const order: SpineEntry[] = entries.filter(isStored);
  const labels = order.map((entry) => entry.storedLabel ?? entry.label);
  const shownAt = (at: number) => shown.get(order[at].uuid) ?? '';

  /** The label of an unsaved passage at `at`, from the ones before it. */
  const labelAt = (at: number, entry: SpineEntry) => {
    const own = shown.get(entry.uuid) ?? '';
    const depth = labelDepth(own);
    for (let i = at - 1; own && i >= 0; i--) {
      if (labelDepth(labels[i]) === depth) {
        if (!shownAt(i).startsWith(prefixOf(own))) return entry.label;
        // A per-Toh variant shares the label of the one before it.
        const variant =
          shownAt(i) === own && !!order[i].toh?.length && !!entry.toh?.length;
        return variant ? labels[i] : incrementLabel(labels[i]);
      }
      if (labels[i] && labelDepth(labels[i]) < depth) {
        // The first passage under its parent, whose label it follows.
        return shownAt(i) && own.startsWith(`${shownAt(i)}.`)
          ? `${labels[i]}${entry.label.slice(shownAt(i).length)}`
          : entry.label;
      }
    }
    return entry.label;
  };

  entries.forEach((entry, at) => {
    if (isStored(entry)) return;
    const label = labelAt(at, entry);
    order.splice(at, 0, entry);
    labels.splice(at, 0, label);
    renumberLabelsFrom(
      labels,
      at,
      order.map(({ toh }) => toh),
    ).forEach((next, index) => (labels[index] = next));
  });
  return new Map(order.map(({ uuid }, at) => [uuid, labels[at]]));
};

const isStored = (entry: SpineEntry) => entry.sort !== undefined;

/**
 * `entries` without `leaving`. An unsaved passage right after one that leaves
 * takes its label, which matters where no passage before it gives it one.
 */
const without = (entries: SpineEntry[], leaving: Set<string>) => {
  let label = '';
  return entries.flatMap((entry) => {
    if (leaving.has(entry.uuid)) {
      label ||= entry.label;
      return [];
    }
    const takes =
      label &&
      !isStored(entry) &&
      labelDepth(entry.label) === labelDepth(label) &&
      entry.label.startsWith(prefixOf(label));
    const staying = takes ? { ...entry, label } : entry;
    label = '';
    return [staying];
  });
};

/** Whether a tab's stored passages are out of their stored order. */
const isReordered = (entries: SpineEntry[], tab: string) => {
  const sorts = entries.flatMap((entry) =>
    entry.tab === tab && entry.sort !== undefined ? [entry.sort] : [],
  );
  return sorts.some((sort, i) => i > 0 && sort < sorts[i - 1]);
};

/** Changes waiting to be saved that relabel passages in their own right. */
export type PendingRelabels = {
  /** The stored labels of deleted passages; undefined where not known. */
  deleted: (string | undefined)[];
  /** Passages labelled by hand. */
  named: Set<string>;
};

/**
 * The labels that change when the unsaved passages `leaving` go, by uuid.
 *
 * Adding them pushed the passages after them down; this puts those back
 * rather than closing the series up. A save writes nothing for a passage the
 * server never had, so a stored gap closed here would only look fixed.
 *
 * Null when the labels cannot be put back this way, for the caller to close
 * the series up instead: a leaving passage is stored, or a delete, a move or
 * a rename waiting to be saved has relabelled the series too.
 */
export const labelsWithoutUnsaved = (
  entries: SpineEntry[],
  leaving: Set<string>,
  { deleted, named }: PendingRelabels,
): Map<string, string> | null => {
  const gone = entries.filter(({ uuid }) => leaving.has(uuid));
  const tabs = new Set(gone.map(({ tab }) => tab));
  if (
    gone.some(isStored) ||
    gone.some(({ label }) =>
      deleted.some(
        (was) => was === undefined || label.startsWith(prefixOf(was)),
      ),
    ) ||
    entries.some(({ uuid, tab }) => tabs.has(tab) && named.has(uuid)) ||
    [...tabs].some((tab) => isReordered(entries, tab))
  ) {
    return null;
  }

  const shown = new Map(entries.map(({ uuid, label }) => [uuid, label]));
  const staying = without(entries, leaving);
  const after = labelsAsAdded(staying, shown);
  if (!deleted.length) {
    return new Map(
      staying.flatMap(({ uuid, tab }): [string, string][] => {
        const to = after.get(uuid) ?? '';
        return tabs.has(tab) && to !== shown.get(uuid) ? [[uuid, to]] : [];
      }),
    );
  }

  // A pending delete elsewhere has closed its own series up, so only what the
  // leaving passages moved goes back, and only if nothing else moved it.
  const before = labelsAsAdded(entries, shown);
  const changed = [...after].filter(([uuid, to]) => before.get(uuid) !== to);
  return [...leaving, ...changed.map(([uuid]) => uuid)].every(
    (uuid) => before.get(uuid) === shown.get(uuid),
  )
    ? new Map(changed)
    : null;
};
