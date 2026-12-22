import { labelDepth } from './labels';
import type { PassageMeta } from './types';

type Entry = Pick<PassageMeta, 'uuid' | 'label' | 'tab' | 'toh'>;

/** Whether two passages are per-Toh variants of one labelled passage. */
const variants = (a: Entry | undefined, b: Entry | undefined) =>
  !!a && !!b && !!a.label && a.label === b.label && !!a.toh && !!b.toh;

/**
 * The positions, `start` to `end` excluded, of entries `first` to `last` with
 * what moves with them: the per-Toh variants of those passages and the child
 * passages labelled under them, or only those deeper than `depth`.
 */
export const unitRange = (
  entries: Entry[],
  first: number,
  last: number,
  depth = 0,
): { start: number; end: number } => {
  const tab = entries[first].tab;
  let start = first;
  while (variants(entries[start - 1], entries[start])) start--;
  const parents = entries
    .slice(first, last + 1)
    .map((entry) => entry.label)
    .filter(Boolean);
  const childAt = (at: number) => {
    const entry = entries[at];
    return (
      labelDepth(entry.label) > depth &&
      parents.some((label) => entry.label.startsWith(`${label}.`))
    );
  };
  let end = last + 1;
  for (; end < entries.length; end++) {
    if (entries[end].tab !== tab) break;
    // Unlabelled passages between children go with them, as the save reads
    // children past them.
    let at = end;
    while (
      at < entries.length &&
      entries[at].tab === tab &&
      !entries[at].label
    ) {
      at++;
    }
    if (at > end) {
      if (at < entries.length && entries[at].tab === tab && childAt(at)) {
        end = at;
        continue;
      }
      break;
    }
    if (!childAt(end) && !variants(entries[end - 1], entries[end])) break;
  }
  return { start, end };
};

/** A row and what moves with it, as one step of a move. */
export type MoveUnit = { head: string; uuids: string[] };

/**
 * The rows `order` names grouped into what a move of passages at `depth`
 * steps over: a row with its per-Toh variants and its child passages deeper
 * than that. Read from one snapshot of the entries.
 */
export const moveUnitsOf = (
  entries: Entry[],
  order: string[],
  depth: number,
): MoveUnit[] => {
  const indexOf = new Map(entries.map((entry, at) => [entry.uuid, at]));
  const units: MoveUnit[] = [];
  const covered = new Set<string>();
  order.forEach((uuid) => {
    const at = indexOf.get(uuid);
    if (at === undefined || covered.has(uuid)) return;
    const { start, end } = unitRange(entries, at, at, depth);
    const uuids = entries.slice(start, end).map((entry) => entry.uuid);
    uuids.forEach((each) => covered.add(each));
    units.push({ head: uuid, uuids });
  });
  return units;
};
