import {
  labelDepth,
  type MoveUnit,
  type SpineEntry,
  type WorkDocument,
} from '@eightyfourthousand/lib-doc-model';

/** Where a moved run lands: before or after a passage of its tab. */
export type MoveTarget = { uuid: string; edge: 'before' | 'after' };

/** A passage type's section: a heading belongs to the section it heads. */
const sectionOf = (type: string | undefined) => type?.replace(/Header$/, '');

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

/** Whether the stack holds every passage before and after what it shows. */
export type LoadedEdges = { earlier: boolean; more: boolean };

/**
 * Whether a passage not yet saved sits between the run and child passages
 * of its own, as after a split. The save would read those children as still
 * the run's, and refuse to leave them behind.
 */
const splitFromChildren = (tab: SpineEntry[], run: string[]) => {
  const last = tab.findIndex((entry) => entry.uuid === run[run.length - 1]);
  let at = last + 1;
  if (tab[at]?.sort !== undefined) return false;
  while (at < tab.length && tab[at].sort === undefined) at++;
  const next = tab[at]?.label;
  const tops = run.map((uuid) => tab.find((entry) => entry.uuid === uuid));
  return (
    !!next &&
    tops.some((entry) => !!entry?.label && next.startsWith(`${entry.label}.`))
  );
};

/**
 * The plan for moving `uuids`, or why they cannot move. A step that reaches
 * the edge of what is loaded could have more of itself beyond it, so it
 * neither moves nor takes a drop.
 */
export const planRowMove = (
  work: WorkDocument,
  order: string[],
  uuids: string[],
  unloaded: LoadedEdges = { earlier: false, more: false },
): MovePlan | string => {
  const run = work.moveUnit(uuids);
  if (!run) return 'Only passages next to each other move together.';
  const head = work.spine.meta(run[0]);
  const labels = uuids.map((uuid) => work.spine.meta(uuid)?.label ?? '');
  const tops = labels.filter(
    (label) => !labels.some((other) => other && label.startsWith(`${other}.`)),
  );
  const depth = labelDepth(head?.label ?? '');
  if (tops.some((label) => labelDepth(label) !== depth)) {
    return 'Only passages at one level move together.';
  }
  const tab = head ? work.spine.tab(head.tab) : [];
  // Children follow a passage; per-Toh variants can sit either side.
  const atEdge = (members: string[]) =>
    (unloaded.earlier && !!tab[0]?.toh && members.includes(tab[0].uuid)) ||
    (unloaded.more && members.includes(tab[tab.length - 1]?.uuid));
  if (atEdge(run)) {
    return 'Scroll to load the rest of this passage before moving it.';
  }
  if (splitFromChildren(tab, run)) {
    return 'Save before moving this passage: a new passage sits between it and its children.';
  }
  const section = sectionOf(head?.type);
  const units = work.moveUnits(order, depth);
  const moving = new Set(run);
  const inRun = (unit: MoveUnit) => unit.uuids.some((uuid) => moving.has(uuid));
  const first = units.findIndex(inRun);
  if (first < 0) return 'This passage is not shown here.';
  const last = units.length - 1 - [...units].reverse().findIndex(inRun);
  const allowed = (unit: MoveUnit) =>
    !inRun(unit) &&
    !atEdge(unit.uuids) &&
    sectionOf(work.spine.meta(unit.head)?.type) === section;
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
