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

describe('planRowMove', () => {
  it('steps over a passage with its children as one', () => {
    const plan = planRowMove(build(), order, ['a']);
    expect(plan?.below.map((unit) => unit.head)).toEqual(['b', 'c']);
    expect(plan && steppedTarget(plan, 2)).toEqual({
      uuid: 'c',
      edge: 'after',
    });
  });

  it('moves a passage with its children', () => {
    expect(planRowMove(build(), order, ['b'])?.run).toEqual(['b', 'b1']);
  });

  it('keeps a passage in its section, headings included', () => {
    const plan = planRowMove(build(), order, ['c']);
    expect(plan?.above.map((unit) => unit.head)).toEqual(['b', 'a', 'h']);
    expect(plan && stepRange(plan)).toEqual({ min: -3, max: 0 });
    expect(plan && steppedTarget(plan, -9)).toEqual({
      uuid: 'h',
      edge: 'before',
    });
  });

  it('refuses passages that are not contiguous', () => {
    expect(planRowMove(build(), order, ['a', 'c'])).toBeNull();
  });
});

describe('pointedTarget', () => {
  const plan = () => {
    const made = planRowMove(build(), order, ['c']);
    if (!made) throw new Error('no plan');
    return made;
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
