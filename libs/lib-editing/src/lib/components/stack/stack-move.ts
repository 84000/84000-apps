import type { WorkDocument } from '@eightyfourthousand/lib-doc-model';

/** Where a moved run lands: before or after a passage of its tab. */
export type MoveTarget = { uuid: string; edge: 'before' | 'after' };

/** A row and what moves with it, as one step of a move. */
export type MoveUnit = { head: string; uuids: string[] };

/** A passage type's section: a heading belongs to the section it heads. */
const sectionOf = (type: string | undefined) => type?.replace(/Header$/, '');

/**
 * The drawn rows grouped into what a move of passages at `depth` steps over:
 * a row with its per-Toh variants and its child passages deeper than that.
 */
const moveUnits = (
  work: WorkDocument,
  order: string[],
  depth: number,
): MoveUnit[] => {
  const units: MoveUnit[] = [];
  const covered = new Set<string>();
  order.forEach((uuid) => {
    if (covered.has(uuid)) return;
    const uuids = work.moveUnit([uuid], depth) ?? [uuid];
    uuids.forEach((each) => covered.add(each));
    units.push({ head: uuid, uuids });
  });
  return units;
};

/**
 * A passage run being moved: what moves, and the steps it can land next to.
 * Passages stay in their own section of the tab, so a summary passage never
 * lands amid the introduction.
 */
export type MovePlan = {
  run: string[];
  /** The steps above the run, nearest first. */
  above: MoveUnit[];
  /** The steps below the run, nearest first. */
  below: MoveUnit[];
};

/** The plan for moving `uuids`, or null when they cannot move together. */
export const planRowMove = (
  work: WorkDocument,
  order: string[],
  uuids: string[],
): MovePlan | null => {
  const run = work.moveUnit(uuids);
  if (!run) return null;
  const head = work.spine.meta(run[0]);
  const section = sectionOf(head?.type);
  const depth = head?.label ? head.label.split('.').length : 0;
  const units = moveUnits(work, order, depth);
  const moving = new Set(run);
  const inRun = (unit: MoveUnit) => unit.uuids.some((uuid) => moving.has(uuid));
  const first = units.findIndex(inRun);
  if (first < 0) return null;
  const last = units.length - 1 - [...units].reverse().findIndex(inRun);
  const allowed = (unit: MoveUnit) =>
    !inRun(unit) && sectionOf(work.spine.meta(unit.head)?.type) === section;
  return {
    run,
    above: units.slice(0, first).reverse().filter(allowed),
    below: units.slice(last + 1).filter(allowed),
  };
};

/**
 * Where a keyboard move `steps` rows away lands: after the step that far
 * below, or before the one that far above. Null at no distance.
 */
export const steppedTarget = (
  plan: MovePlan,
  steps: number,
): MoveTarget | null => {
  if (steps > 0) {
    const unit = plan.below[Math.min(steps, plan.below.length) - 1];
    return unit ? { uuid: unit.head, edge: 'after' } : null;
  }
  if (steps < 0) {
    const unit = plan.above[Math.min(-steps, plan.above.length) - 1];
    return unit ? { uuid: unit.head, edge: 'before' } : null;
  }
  return null;
};

/** The furthest a keyboard move can go each way, in steps. */
export const stepRange = (plan: MovePlan) => ({
  min: -plan.above.length,
  max: plan.below.length,
});

/**
 * Where a pointer over row `uuid` drops: before a step when over the upper
 * half of its first row, after it anywhere else. Null over the run itself or
 * a step it cannot land next to.
 */
export const pointedTarget = (
  plan: MovePlan,
  uuid: string,
  upper: boolean,
): MoveTarget | null => {
  const unit = [...plan.above, ...plan.below].find((each) =>
    each.uuids.includes(uuid),
  );
  if (!unit) return null;
  return {
    uuid: unit.head,
    edge: upper && uuid === unit.head ? 'before' : 'after',
  };
};

/** The unit a target names, for drawing where it lands. */
export const unitOf = (plan: MovePlan, target: MoveTarget) =>
  [...plan.above, ...plan.below].find((unit) => unit.head === target.uuid);
