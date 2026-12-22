import { incrementLabel, labelDepth, renumberLabelsFrom } from './labels';
import type { LabelChange, SpineEntry } from './types';

type Slot = Pick<SpineEntry, 'uuid' | 'label' | 'toh'>;

const prefixOf = (label: string) => label.slice(0, label.lastIndexOf('.') + 1);

/** Whether a label ends in a number that renumbering can change. */
export const isNumbered = (label: string) => /(^|\.)\d+$/.test(label);

/**
 * The passage before `at` that says what its number is: the one before it in
 * its series, or its parent when it is the first under it. -1 if neither is
 * among `rows`; `ended` is then whether the series is known to start at `at`.
 */
const slotBefore = (
  rows: Slot[],
  at: number,
): { index: number; ended: boolean } => {
  const { label } = rows[at];
  const depth = labelDepth(label);
  const prefix = prefixOf(label);
  for (let i = at - 1; i >= 0; i--) {
    const other = rows[i].label;
    if (!other || labelDepth(other) > depth) continue;
    const before =
      labelDepth(other) === depth
        ? prefixOf(other) === prefix
        : prefix === `${other}.`;
    return { index: before ? i : -1, ended: true };
  }
  return { index: -1, ended: false };
};

/** The index after the last passage of the series `at` is in, children included. */
const seriesEnd = (rows: Slot[], at: number): number => {
  const { label } = rows[at];
  const depth = labelDepth(label);
  const prefix = prefixOf(label);
  const end = rows.findIndex(
    (row, i) =>
      i > at &&
      !!row.label &&
      (labelDepth(row.label) < depth || !row.label.startsWith(prefix)),
  );
  return end < 0 ? rows.length : end;
};

/**
 * Which ends of a series reach past `rows`, a tab's loaded passages, so that
 * more must be loaded before it can be renumbered from `uuid`.
 */
export const seriesReachesPast = (rows: Slot[], uuid: string) => {
  const at = rows.findIndex((row) => row.uuid === uuid);
  return at < 0
    ? { before: false, after: false }
    : {
        before: !slotBefore(rows, at).ended,
        after: seriesEnd(rows, at) === rows.length,
      };
};

/** What renumbering a series from one of its passages does. */
export type SeriesRenumbering = {
  /** The labels it changes, in order. */
  changes: LabelChange[];
  /** The passage it starts at and every one after it in its series. */
  uuids: string[];
};

const hasToh = ({ toh }: Slot) => !!toh?.length;

/** The label a passage has when it follows on from the one before it. */
const labelFollowing = (rows: Slot[], at: number) => {
  const { label } = rows[at];
  const { index } = slotBefore(rows, at);
  if (index < 0) return label;
  const before = rows[index];
  if (labelDepth(before.label) < labelDepth(label)) return `${before.label}.1`;
  // Per-Toh variants of one passage share its label.
  const variant = before.label === label && hasToh(before) && hasToh(rows[at]);
  return variant ? label : incrementLabel(before.label);
};

/**
 * Number the series of `uuid` from there on: it follows the passage before
 * it, and each one after follows on, to the end of the series. `rows` are
 * its tab's passages in order. Null when it has no number.
 */
export const renumberSeries = (
  rows: Slot[],
  uuid: string,
): SeriesRenumbering | null => {
  const at = rows.findIndex((row) => row.uuid === uuid);
  if (at < 0 || !isNumbered(rows[at].label)) return null;
  const end = seriesEnd(rows, at);
  const labels = rows.slice(0, end).map((row) => row.label);
  const next = renumberLabelsFrom(
    labels,
    at,
    rows.map((row) => row.toh),
    undefined,
    { anchorTo: labelFollowing(rows, at) },
  );
  return {
    changes: [...next]
      .filter(([i, to]) => labels[i] !== to)
      .map(([i, to]) => ({ uuid: rows[i].uuid, from: labels[i], to })),
    uuids: rows.slice(at, end).map((row) => row.uuid),
  };
};
