import type { Passage } from '../../types';
import { planWorkLabels, type LabelRow } from './labels';

const row = (
  uuid: string,
  label: string,
  sort: number,
  type = 'translation',
): LabelRow => ({ uuid, label, sort, toh: null, type });

const saved = (
  uuid: string,
  label: string,
  sort: number,
  type = 'translation',
): Passage => ({
  uuid,
  workUuid: 'w',
  content: uuid,
  label,
  sort,
  type: type as Passage['type'],
  annotations: [],
});

/**
 * Every passage's label after moving `moved`, given the label index as it
 * stands after the save's shifts.
 */
const afterMoves = (index: LabelRow[], moved: Passage[]) => {
  const changed = planWorkLabels({
    index,
    toSave: moved,
    newUuids: new Set(),
    movedUuids: new Set(moved.map((passage) => passage.uuid)),
    deletedUuids: new Set(),
    clientRenumberedUuids: new Set(moved.map((passage) => passage.uuid)),
  }).final;
  const sorts = new Map(index.map((r) => [r.uuid, r.sort]));
  moved.forEach((passage) => sorts.set(passage.uuid, passage.sort));
  return [...sorts]
    .sort((a, b) => a[1] - b[1])
    .map(([uuid]) => {
      const label =
        changed.get(uuid) ??
        moved.find((passage) => passage.uuid === uuid)?.label ??
        index.find((r) => r.uuid === uuid)?.label;
      return `${uuid}=${label}`;
    });
};

describe('planWorkLabels for moves', () => {
  it('renumbers where a passage left and where it landed, moving down', () => {
    // a moved after c; the shift opened sort 4, pushing d to 5.
    const index = [
      row('a', '1.1', 1),
      row('b', '1.2', 2),
      row('c', '1.3', 3),
      row('d', '1.4', 5),
    ];
    expect(afterMoves(index, [saved('a', '1.3', 4)])).toEqual([
      'b=1.1',
      'c=1.2',
      'a=1.3',
      'd=1.4',
    ]);
  });

  it('renumbers both places moving up', () => {
    // d moved before a; the shift pushed a..d up by one.
    const index = [
      row('a', '1.1', 2),
      row('b', '1.2', 3),
      row('c', '1.3', 4),
      row('d', '1.4', 5),
    ];
    expect(afterMoves(index, [saved('d', '1.1', 1)])).toEqual([
      'd=1.1',
      'a=1.2',
      'b=1.3',
      'c=1.4',
    ]);
  });

  it('corrects a moved passage sent with its old label', () => {
    const index = [
      row('a', '1.1', 1),
      row('b', '1.2', 2),
      row('c', '1.3', 3),
      row('d', '1.4', 5),
    ];
    expect(afterMoves(index, [saved('a', '1.1', 4)])).toEqual([
      'b=1.1',
      'c=1.2',
      'a=1.3',
      'd=1.4',
    ]);
  });

  it('moves a passage with its children', () => {
    // 1.2 and its children moved after 1.4, into free sorts 7 to 9.
    const index = [
      row('p1', '1.1', 1),
      row('p2', '1.2', 2),
      row('c1', '1.2.1', 3),
      row('c2', '1.2.2', 4),
      row('p3', '1.3', 5),
      row('p4', '1.4', 6),
    ];
    const moved = [
      saved('p2', '1.4', 7),
      saved('c1', '1.4.1', 8),
      saved('c2', '1.4.2', 9),
    ];
    expect(afterMoves(index, moved)).toEqual([
      'p1=1.1',
      'p3=1.2',
      'p4=1.3',
      'p2=1.4',
      'c1=1.4.1',
      'c2=1.4.2',
    ]);
  });

  it('leaves the series of another tab alone', () => {
    // Endnotes labelled as the translation is: n2 moved after n3.
    const index = [
      row('n1', '1', 1, 'endnotes'),
      row('n2', '2', 2, 'endnotes'),
      row('n3', '3', 3, 'endnotes'),
      row('t1', '1', 100),
    ];
    expect(afterMoves(index, [saved('n2', '3', 4, 'endnotes')])).toEqual([
      'n1=1',
      'n3=2',
      'n2=3',
      't1=1',
    ]);
  });

  it('changes no label when an unlabelled passage moves', () => {
    const changed = planWorkLabels({
      index: [row('x', '1', 1, 'abbreviations')],
      toSave: [saved('ab', '', 5, 'abbreviations')],
      newUuids: new Set(),
      movedUuids: new Set(['ab']),
      deletedUuids: new Set(),
      clientRenumberedUuids: new Set(['ab']),
    }).final;
    expect(changed.size).toBe(0);
  });
});
