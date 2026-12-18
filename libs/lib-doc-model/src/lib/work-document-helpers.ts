import type { JSONContent } from '@tiptap/core';
import type { Spine } from './spine';
import type { LabelChange, PassageMeta } from './types';

/** The block an otherwise empty passage holds. */
export const EMPTY_PARAGRAPH: JSONContent = { type: 'paragraph' };

/**
 * Collapse repeated label changes for one passage into a single change.
 *
 * An operation that removes and inserts in the same breath renumbers the run
 * twice, so a passage can appear in both batches. Undo applies each change's
 * `from` independently, so a passage listed twice would be restored to the
 * intermediate label rather than the one it started with: keep the first
 * `from` and the last `to`, and drop whatever ends where it began.
 */
export const collapseLabelChanges = (changes: LabelChange[]): LabelChange[] => {
  const merged = new Map<string, LabelChange>();
  changes.forEach((change) => {
    const seen = merged.get(change.uuid);
    if (seen) seen.to = change.to;
    else merged.set(change.uuid, { ...change });
  });
  return [...merged.values()].filter((change) => change.from !== change.to);
};

/** An empty paragraph carries no text and no structure worth keeping. */
export const isBlankParagraph = (node: JSONContent | undefined): boolean =>
  !!node && node.type === 'paragraph' && !node.content?.length;

/**
 * Trim a blank paragraph from either side of a merge seam.
 *
 * Only a paragraph, and only an empty one: an empty heading or line group is
 * structure a merge has no business discarding, and a paragraph holding even
 * whitespace is content. At most one side is trimmed, so merging two blank
 * passages still leaves a block to hold the caret.
 */
export const joinAtSeam = (
  head: JSONContent[],
  tail: JSONContent[],
): [JSONContent[], JSONContent[]] => {
  if (tail.length && isBlankParagraph(tail[0])) {
    return [head, tail.slice(1)];
  }
  if (head.length && isBlankParagraph(head[head.length - 1])) {
    return [head.slice(0, -1), tail];
  }
  return [head, tail];
};

const depthOf = (label: string) => (label ? label.split('.').length : 0);

/** Whether two passages are per-Toh variants of one labelled passage. */
const variants = (a: PassageMeta | null, b: PassageMeta | null) =>
  !!a && !!b && !!a.label && a.label === b.label && !!a.toh && !!b.toh;

/**
 * A contiguous run of passages with what moves with it, in spine order: the
 * per-Toh variants of its passages and the child passages labelled under
 * them, or only those deeper than `depth`. Null when the passages are not a
 * contiguous run of one tab.
 */
export const withChildren = (
  spine: Spine,
  uuids: string[],
  depth = 0,
): string[] | null => {
  const indices = [...new Set(uuids)]
    .map((uuid) => spine.indexOf(uuid))
    .sort((a, b) => a - b);
  if (!indices.length || indices[0] < 0) return null;
  if (indices.some((index, i) => index !== indices[0] + i)) return null;
  const run = indices.map((index) => spine.uuidAt(index) as string);
  const tab = spine.meta(run[0])?.tab;
  if (run.some((uuid) => spine.meta(uuid)?.tab !== tab)) return null;
  const metaAt = (at: number) => spine.meta(spine.uuidAt(at) ?? '');
  for (let at = indices[0] - 1; variants(metaAt(at), metaAt(at + 1)); at--) {
    run.unshift(spine.uuidAt(at) as string);
  }
  const parents = run
    .map((uuid) => spine.meta(uuid)?.label)
    .filter((label): label is string => !!label);
  for (let at = indices[indices.length - 1] + 1; at < spine.length; at++) {
    const meta = metaAt(at);
    if (!meta || meta.tab !== tab) break;
    const child =
      depthOf(meta.label) > depth &&
      parents.some((label) => meta.label.startsWith(`${label}.`));
    if (!child && !variants(metaAt(at - 1), meta)) break;
    run.push(meta.uuid);
  }
  return run;
};

/**
 * Where a run lands next to `target`: the position of its first passage once
 * moved, and the passage that followed it before, if one of its tab did.
 * Before or after a passage means before or after its variants, and after
 * its children deeper than the run. Null when the target is in the run or
 * another tab.
 */
export const planMove = (
  spine: Spine,
  run: string[],
  target: { uuid: string; edge: 'before' | 'after' },
): { from: number; to: number; source: string | null } | null => {
  const meta = spine.meta(target.uuid);
  const tab = spine.meta(run[0])?.tab;
  if (!meta || meta.tab !== tab || run.includes(target.uuid)) return null;
  const depth = depthOf(spine.meta(run[0])?.label ?? '');
  const unit = withChildren(spine, [target.uuid], depth) ?? [target.uuid];
  // Its children up to the run, when the run is one of them.
  const inRun = unit.findIndex((uuid) => run.includes(uuid));
  const landing = inRun < 0 ? unit : unit.slice(0, inRun);
  const from = spine.indexOf(run[0]);
  const moving = new Set(run);
  const rest = spine.uuids().filter((uuid) => !moving.has(uuid));
  const to =
    target.edge === 'after'
      ? rest.indexOf(landing[landing.length - 1]) + 1
      : rest.indexOf(landing[0]);
  const next = spine.uuidAt(from + run.length);
  return {
    from,
    to,
    source: next && spine.meta(next)?.tab === tab ? next : null,
  };
};
