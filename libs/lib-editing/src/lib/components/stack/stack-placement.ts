import type {
  NewPassageAnchor,
  Passage,
  PassageAnchor,
} from '@eightyfourthousand/data-access';
import type {
  SpineEntry,
  WorkDocument,
} from '@eightyfourthousand/lib-doc-model';

/**
 * The positions of the longest run, in order, whose sorts never go down,
 * counting each position at its weight.
 */
const heaviestSortedRun = (sorts: number[], weights: number[]): Set<number> => {
  const ranks = [...new Set(sorts)].sort((a, b) => a - b);
  const rankOf = new Map(ranks.map((sort, i) => [sort, i + 1]));
  // A Fenwick tree over sort ranks, holding the best run ending at or below
  // each rank.
  const tree: { total: number; at: number }[] = Array.from(
    { length: ranks.length + 1 },
    () => ({ total: 0, at: -1 }),
  );
  const best = (rank: number) => {
    let found = { total: 0, at: -1 };
    for (let i = rank; i > 0; i -= i & -i) {
      if (tree[i].total > found.total) found = tree[i];
    }
    return found;
  };
  const previous: number[] = [];
  let end = { total: 0, at: -1 };
  sorts.forEach((sort, at) => {
    const rank = rankOf.get(sort) as number;
    const before = best(rank);
    previous[at] = before.at;
    const run = { total: before.total + weights[at], at };
    if (run.total > end.total) end = run;
    for (let i = rank; i < tree.length; i += i & -i) {
      if (run.total > tree[i].total) tree[i] = run;
    }
  });
  const kept = new Set<number>();
  for (let at = end.at; at >= 0; at = previous[at]) kept.add(at);
  return kept;
};

/** The spine's entries, by tab, each in order. */
const byTab = (entries: SpineEntry[]) => {
  const tabs = new Map<string, SpineEntry[]>();
  entries.forEach((entry) => {
    const list = tabs.get(entry.tab) ?? [];
    list.push(entry);
    tabs.set(entry.tab, list);
  });
  return [...tabs.values()];
};

/**
 * Where a save places passages: the saved ones it moves and the new ones it
 * inserts, each by a saved passage next to it in its tab that stays put.
 *
 * Nothing records a move. A tab's saved passages that are out of order are
 * the moved ones: the most that are in order stay, preferring those with no
 * unsaved change, which a move always marks. One undone back into place is
 * in order again, and isn't moved.
 */
export const placementsFor = (
  work: WorkDocument,
  passages: Passage[],
): {
  anchors: Record<string, NewPassageAnchor>;
  moves: Record<string, PassageAnchor>;
} => {
  const dirty = new Set(work.store.dirty());
  const sent = new Set(passages.map((passage) => passage.uuid));
  const anchors: Record<string, NewPassageAnchor> = {};
  const moves: Record<string, PassageAnchor> = {};

  byTab(work.spine.entries()).forEach((entries) => {
    const saved = entries.filter((entry) => entry.sort !== undefined);
    const kept = heaviestSortedRun(
      saved.map((entry) => entry.sort as number),
      // A clean passage outweighs every changed one together.
      saved.map((entry) => (dirty.has(entry.uuid) ? 1 : saved.length + 1)),
    );
    const stays = new Set(
      saved.flatMap((entry, at) =>
        kept.has(at) || !sent.has(entry.uuid) ? [entry.uuid] : [],
      ),
    );

    const anchorOf = (index: number): NewPassageAnchor => {
      for (let i = index - 1; i >= 0; i--) {
        if (stays.has(entries[i].uuid)) return { after: entries[i].uuid };
      }
      for (let i = index + 1; i < entries.length; i++) {
        if (stays.has(entries[i].uuid)) return { before: entries[i].uuid };
      }
      return null;
    };

    entries.forEach((entry, index) => {
      if (!sent.has(entry.uuid) || stays.has(entry.uuid)) return;
      const anchor = anchorOf(index);
      if (entry.sort === undefined) anchors[entry.uuid] = anchor;
      else if (anchor) moves[entry.uuid] = anchor;
    });
  });
  return { anchors, moves };
};
