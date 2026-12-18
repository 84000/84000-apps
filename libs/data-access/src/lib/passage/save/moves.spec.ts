import type { Passage } from '../../types';
import { checkMoveShape } from './moves';

const passage = (uuid: string): Passage => ({
  uuid,
  workUuid: 'w',
  content: uuid,
  label: '1',
  sort: 1,
  type: 'translation',
  annotations: [],
});

describe('checkMoveShape', () => {
  const passages = [passage('a'), passage('b')];

  it('accepts a move anchored on a passage that stays', () => {
    expect(
      checkMoveShape({
        passages,
        deletedUuids: [],
        moves: { a: { after: 'c' } },
        anchors: { b: { before: 'c' } },
      }),
    ).toBeNull();
  });

  it.each([
    ['a moved passage not in the save', { x: { after: 'c' } }, {}, []],
    ['a passage anchored on itself', { a: { after: 'a' } }, {}, []],
    [
      'an anchor that also moves',
      { a: { after: 'b' }, b: { after: 'c' } },
      {},
      [],
    ],
    ['an anchor the save creates', { a: { after: 'b' } }, { b: null }, []],
    ['an anchor the save deletes', { a: { before: 'd' } }, {}, ['d']],
    [
      'a new passage anchored on a moved one',
      { a: { after: 'c' } },
      { b: { after: 'a' } },
      [],
    ],
  ])('refuses %s', (_name, moves, anchors, deletedUuids) => {
    expect(checkMoveShape({ passages, deletedUuids, moves, anchors })).toEqual(
      expect.any(String),
    );
  });
});
