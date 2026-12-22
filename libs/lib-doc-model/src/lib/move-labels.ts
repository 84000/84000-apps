import {
  incrementLabel,
  labelDepth as depthOf,
  renumberLabelsFrom,
} from './labels';

const prefixOf = (label: string) =>
  depthOf(label) > 1 ? `${label.split('.').slice(0, -1).join('.')}.` : '';

/**
 * The labels after a run of passages moved, by position in the new order.
 *
 * The run's top passages are numbered in the series where they landed and the
 * series they left closes up, as a delete and an insert would. Child
 * passages follow their parent's new number, in the run and among the
 * passages the renumbering passes, as the save numbers them: what moves with
 * a passage is found by its label.
 */
export const labelsAfterMove = ({
  labels: input,
  tohs,
  start,
  end,
  first,
  source,
}: {
  /** Every label, in the order after the move. */
  labels: string[];
  tohs?: unknown[];
  /** Where the run is now: positions `start` to `end`, end excluded. */
  start: number;
  end: number;
  /** The first position of the run's tab. */
  first: number;
  /**
   * Where the passage that followed the run before the move is now, or -1
   * when it was last in its tab.
   */
  source: number;
}): Map<number, string> => {
  const labels = [...input];
  const run = labels.slice(start, end);
  const headDepth = Math.min(...run.filter(Boolean).map(depthOf));
  if (!Number.isFinite(headDepth)) return new Map();
  const heads = run.flatMap((label, i) =>
    label && depthOf(label) === headDepth ? [start + i] : [],
  );
  const original = new Map(heads.map((at) => [at, labels[at]]));
  const prefix = prefixOf(labels[heads[0]]);
  const inSeries = (label: string) =>
    depthOf(label) === headDepth && label.startsWith(prefix);

  /** The nearest label at or above the run's depth from `at`, stepping by `step`. */
  const nearest = (at: number, step: 1 | -1, stop: number) => {
    for (let i = at; step < 0 ? i >= stop : i < stop; i += step) {
      if (labels[i] && depthOf(labels[i]) <= headDepth) return i;
    }
    return -1;
  };

  // Where it landed: after the passage before it at its depth, first under
  // the one above it, or in the place of the one after it.
  const before = nearest(start - 1, -1, first);
  const after = nearest(end, 1, labels.length);
  let next = original.get(heads[0]) as string;
  if (before >= 0 && depthOf(labels[before]) === headDepth) {
    next = incrementLabel(labels[before]);
  } else if (before >= 0 && depthOf(labels[before]) === headDepth - 1) {
    next = `${labels[before]}.1`;
  } else if (after >= 0 && depthOf(labels[after]) === headDepth) {
    next = labels[after];
  }
  // Per-Toh variants share their number.
  heads.forEach((at, i) => {
    if (i > 0 && original.get(at) !== original.get(heads[i - 1])) {
      next = incrementLabel(next);
    }
    labels[at] = next;
  });

  // Where it left: the series closes up after the passage before the gap, or
  // from the passage that now holds the gap's first number.
  const walks = [heads[heads.length - 1]];
  const gapBefore = source >= 0 ? nearest(source - 1, -1, first) : -1;
  const outside = (at: number) => at < start || at >= end;
  if (gapBefore >= 0 && outside(gapBefore) && inSeries(labels[gapBefore])) {
    walks.push(gapBefore);
  } else if (source >= 0 && outside(source) && inSeries(labels[source])) {
    labels[source] = original.get(heads[0]) as string;
    walks.push(source);
  }
  walks
    .sort((a, b) => a - b)
    .forEach((anchor) =>
      renumberLabelsFrom(labels, anchor, tohs).forEach(
        (label, at) => (labels[at] = label),
      ),
    );

  // Children of the passages the renumbering passed take their new number.
  for (let at = 0; at < labels.length; at++) {
    if (!input[at] || labels[at] === input[at] || !outside(at)) continue;
    const from = `${input[at]}.`;
    for (let j = at + 1; j < labels.length && outside(j); j++) {
      if (!input[j].startsWith(from)) {
        if (input[j] !== input[at]) break;
        continue;
      }
      labels[j] = `${labels[at]}.${input[j].slice(from.length)}`;
    }
  }

  // Children in the run take their head's new number.
  let head = -1;
  for (let at = start; at < end; at++) {
    if (original.has(at)) {
      head = at;
      continue;
    }
    const from = head >= 0 ? `${original.get(head)}.` : '';
    if (from && labels[at].startsWith(from)) {
      labels[at] = `${labels[head]}.${labels[at].slice(from.length)}`;
    }
  }

  return new Map(
    labels.flatMap((label, at): [number, string][] =>
      label !== input[at] ? [[at, label]] : [],
    ),
  );
};
