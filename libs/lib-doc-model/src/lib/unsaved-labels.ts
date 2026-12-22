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
  const tohs = order.map(({ toh }) => toh);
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
    tohs.splice(at, 0, entry.toh);
    renumberLabelsFrom(labels, at, tohs).forEach(
      (next, index) => (labels[index] = next),
    );
  });
  return new Map(order.map(({ uuid }, at) => [uuid, labels[at]]));
};

const isStored = (entry: SpineEntry) => entry.sort !== undefined;

/**
 * `entries` without `leaving`. An unsaved passage right after one that leaves
 * takes its label, which matters where no passage before it gives it one. One
 * named by hand gives the label it had before.
 */
const without = (
  entries: SpineEntry[],
  leaving: Set<string>,
  named: Map<string, string>,
) => {
  let label = '';
  return entries.flatMap((entry) => {
    if (leaving.has(entry.uuid)) {
      label ||= named.get(entry.uuid) ?? entry.label;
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

/** Whether the stored passages are out of their stored order. */
const isReordered = (entries: SpineEntry[]) => {
  const sorts = entries.flatMap(({ sort }) => (sort === undefined ? [] : sort));
  return sorts.some((sort, i) => i > 0 && sort < sorts[i - 1]);
};

/** Changes waiting to be saved that relabel passages in their own right. */
export type PendingRelabels = {
  /** The stored labels of deleted passages; undefined where not known. */
  deleted: (string | undefined)[];
  /** Passages labelled by hand, with the label they had before. */
  named: Map<string, string>;
  /** Whether a passage's series was renumbered. */
  isRenumbered: (entry: SpineEntry) => boolean;
  /** Passages put back after a save deleted them, with the label they had. */
  restored: Set<string>;
};

/**
 * The labels that change when the unsaved passages `leaving` go, by uuid.
 *
 * Adding them pushed the passages after them down; this puts those back
 * rather than closing the series up. A save writes nothing for a passage the
 * server never had, so a stored gap closed here would only look fixed.
 *
 * Null when the labels cannot be put back this way, for the caller to close
 * the series up instead: a leaving passage is stored, or another change
 * waiting to be saved has relabelled the series too.
 */
export const labelsWithoutUnsaved = (
  all: SpineEntry[],
  leaving: Set<string>,
  pending: PendingRelabels,
): Map<string, string> | null => {
  const gone = all.filter(({ uuid }) => leaving.has(uuid));
  if (gone.some(isStored)) return null;

  // Each tab numbers its own passages.
  const labels = new Map<string, string>();
  for (const tab of new Set(gone.map((entry) => entry.tab))) {
    const entries = all.filter((entry) => entry.tab === tab);
    const restored = labelsWithoutInTab(entries, leaving, pending);
    if (!restored) return null;
    restored.forEach((label, uuid) => labels.set(uuid, label));
  }
  return labels;
};

const labelsWithoutInTab = (
  entries: SpineEntry[],
  leaving: Set<string>,
  { deleted, named, isRenumbered, restored }: PendingRelabels,
): Map<string, string> | null => {
  const staying = without(entries, leaving, named);
  const closesUp = ({ uuid, label }: SpineEntry) =>
    leaving.has(uuid) &&
    deleted.some((was) => was === undefined || label.startsWith(prefixOf(was)));
  if (
    entries.some((entry) => leaving.has(entry.uuid) && isRenumbered(entry)) ||
    entries.some(closesUp) ||
    staying.some(({ uuid }) => named.has(uuid)) ||
    isReordered(entries)
  ) {
    return null;
  }

  const shown = new Map(entries.map(({ uuid, label }) => [uuid, label]));
  const before = labelsAsAdded(entries, shown);
  // One put back has the label it had, which adding it may not account for.
  const kept = ({ uuid }: SpineEntry) =>
    !restored.has(uuid) || before.get(uuid) === shown.get(uuid);
  if (!staying.every(kept)) return null;
  const after = labelsAsAdded(staying, shown);
  if (!deleted.length) {
    const left = new Set(entries.filter(isRenumbered).map(({ uuid }) => uuid));
    return new Map(
      [...after].filter(
        ([uuid, to]) => to !== shown.get(uuid) && !left.has(uuid),
      ),
    );
  }

  // A pending delete elsewhere has closed its own series up, so only what the
  // leaving passages moved goes back, and only if nothing else moved it.
  const changed = [...after].filter(([uuid, to]) => before.get(uuid) !== to);
  return [...leaving, ...changed.map(([uuid]) => uuid)].every(
    (uuid) => before.get(uuid) === shown.get(uuid),
  )
    ? new Map(changed)
    : null;
};
