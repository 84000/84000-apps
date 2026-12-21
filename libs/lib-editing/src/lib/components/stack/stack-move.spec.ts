import { Schema } from '@tiptap/pm/model';
import { WorkDocument } from '@eightyfourthousand/lib-doc-model';

import {
  planRowMove,
  pointedTarget,
  steppedTarget,
  stepRange,
} from './stack-move';

const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'inline*' },
    text: { group: 'inline' },
  },
});

/** Two prologue passages, then a chapter of translation with children. */
const build = () => {
  const work = new WorkDocument({ workUuid: 'w1', schema });
  work.seedSpine([
    { uuid: 'p1', label: 'p.1', type: 'prologue' },
    { uuid: 'p2', label: 'p.2', type: 'prologue' },
    { uuid: 'h', label: '1', type: 'translationHeader' },
    { uuid: 'a', label: '1.1', type: 'translation' },
    { uuid: 'b', label: '1.2', type: 'translation' },
    { uuid: 'b1', label: '1.2.1', type: 'translation' },
    { uuid: 'c', label: '1.3', type: 'translation' },
  ]);
  return work;
};

const order = ['p1', 'p2', 'h', 'a', 'b', 'b1', 'c'];

/** The plan for moving `uuids`, failing the test when they cannot move. */
const planOf = (uuids: string[], work = build()) => {
  const plan = planRowMove(work, order, uuids);
  if (typeof plan === 'string') throw new Error(plan);
  return plan;
};

describe('planRowMove', () => {
  it('steps over a passage with its children as one', () => {
    const plan = planOf(['a']);
    expect(plan.below.map((unit) => unit.head)).toEqual(['b', 'c']);
    expect(steppedTarget(plan, 2)).toEqual({
      uuid: 'c',
      edge: 'after',
    });
  });

  it('moves a passage with its children', () => {
    expect(planOf(['b']).run).toEqual(['b', 'b1']);
  });

  it('keeps a passage in its section, headings included', () => {
    const plan = planOf(['c']);
    expect(plan.above.map((unit) => unit.head)).toEqual(['b', 'a', 'h']);
    expect(stepRange(plan)).toEqual({ min: -3, max: 0 });
    expect(steppedTarget(plan, -9)).toEqual({
      uuid: 'h',
      edge: 'before',
    });
  });

  it('refuses passages that are not contiguous', () => {
    expect(planRowMove(build(), order, ['a', 'c'])).toMatch(/next to each/);
  });

  it('refuses passages at different levels', () => {
    expect(planRowMove(build(), order, ['b1', 'c'])).toMatch(/one level/);
  });

  it('moves a passage and its own children chosen together', () => {
    expect(planOf(['b', 'b1']).run).toEqual(['b', 'b1']);
  });

  it('refuses a passage a split has parted from its saved children', () => {
    const work = new WorkDocument({ workUuid: 'w1', schema });
    work.seedSpine([
      { uuid: 'a', label: '1', type: 'translation', sort: 1 },
      { uuid: 'b', label: '2', type: 'translation', sort: 2 },
      { uuid: 'b1', label: '2.1', type: 'translation', sort: 3 },
      { uuid: 'c', label: '3', type: 'translation', sort: 4 },
    ]);
    const split = work.split('b', 0);
    if (!split) throw new Error('no split');
    const shown = ['a', 'b', split.uuid, 'b1', 'c'];
    expect(planRowMove(work, shown, ['b'])).toMatch(/Save before/);
    expect(typeof planRowMove(work, shown, ['c'])).toBe('object');
  });

  it('refuses a passage whose children may run past what is loaded', () => {
    const edges = { earlier: false, more: true };
    expect(planRowMove(build(), order, ['c'], edges)).toMatch(/Scroll/);
    const plan = planRowMove(build(), order, ['a'], edges);
    if (typeof plan === 'string') throw new Error(plan);
    expect(plan.below.map((unit) => unit.head)).toEqual(['b']);
  });
});

describe('pointedTarget', () => {
  const plan = () => {
    return planOf(['c']);
  };

  it('drops before a row from its upper half, after it from its lower', () => {
    expect(pointedTarget(plan(), 'a', true)).toEqual({
      uuid: 'a',
      edge: 'before',
    });
    expect(pointedTarget(plan(), 'a', false)).toEqual({
      uuid: 'a',
      edge: 'after',
    });
  });

  it('drops after the whole of a passage over one of its children', () => {
    expect(pointedTarget(plan(), 'b1', true)).toEqual({
      uuid: 'b',
      edge: 'after',
    });
  });

  it('drops nowhere over the run or another section', () => {
    expect(pointedTarget(plan(), 'c', true)).toBeNull();
    expect(pointedTarget(plan(), 'p2', false)).toBeNull();
  });
});
