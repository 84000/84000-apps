import type { Spine } from '@eightyfourthousand/lib-doc-model';

/** The first position in sorted `list` at or (with `above`) past `sort`. */
const bound = (list: number[], sort: number, above: boolean) => {
  let [low, high] = [0, list.length];
  while (low < high) {
    const mid = (low + high) >> 1;
    if (above ? list[mid] <= sort : list[mid] < sort) low = mid + 1;
    else high = mid;
  }
  return low;
};

/**
 * Whether the server reads spine entry `index` right after entry `index - 1`.
 *
 * A passage moved and not yet saved sits in the spine where the server does
 * not have it. The two orders agree only where no stored passage of the tab
 * sorts between neighbours. Passages not yet saved are in no stored order,
 * so they agree with anything.
 */
export const storeOrder = (spine: Spine): ((index: number) => boolean) => {
  const entries = spine.entries();
  const sortsByTab = new Map<string, number[]>();
  entries.forEach(({ sort, tab }) => {
    if (sort === undefined) return;
    const list = sortsByTab.get(tab) ?? [];
    list.push(sort);
    sortsByTab.set(tab, list);
  });
  sortsByTab.forEach((list) => list.sort((a, b) => a - b));

  /** The last stored sort at or before `index` in its tab. */
  const storedBefore = (index: number) => {
    const tab = entries[index]?.tab;
    for (let at = index; at >= 0 && entries[at].tab === tab; at--) {
      const sort = entries[at].sort;
      if (sort !== undefined) return sort;
    }
    return undefined;
  };

  return (index: number) => {
    const entry = entries[index];
    const previous = index > 0 ? storedBefore(index - 1) : undefined;
    if (entry?.sort === undefined || previous === undefined) return true;
    if (previous > entry.sort) return false;
    const list = sortsByTab.get(entry.tab) ?? [];
    return bound(list, entry.sort, false) - bound(list, previous, true) <= 0;
  };
};
