import { isNumbered, renumberSeries, seriesReachesPast } from './series';

type Row = { uuid: string; label: string; toh?: never };

/** Rows `p0`, `p1`… of these labels; `label@toh` gives one a Toh. */
const rows = (...labels: string[]): Row[] =>
  labels.map((text, i) => {
    const [label, toh] = text.split('@');
    return { uuid: `p${i}`, label, ...(toh ? { toh: toh as never } : {}) };
  });

const after = (list: Row[], uuid: string) => {
  const plan = renumberSeries(list, uuid);
  const to = new Map(plan?.changes.map((change) => [change.uuid, change.to]));
  return list.map((row) => to.get(row.uuid) ?? row.label);
};

describe('renumberSeries', () => {
  it.each([
    ['a gap', 'p2', ['1.1', '1.2', '1.4', '1.5'], ['1.1', '1.2', '1.3', '1.4']],
    [
      'later gaps too',
      'p1',
      ['1.1', '1.3', '1.4', '1.7', '1.8'],
      ['1.1', '1.2', '1.3', '1.4', '1.5'],
    ],
    [
      'a gap past labels already right',
      'p1',
      ['1.1', '1.2', '1.3', '1.5'],
      ['1.1', '1.2', '1.3', '1.4'],
    ],
    [
      'a duplicate',
      'p2',
      ['1.1', '1.2', '1.2', '1.3'],
      ['1.1', '1.2', '1.3', '1.4'],
    ],
    [
      'a step back',
      'p2',
      ['1.4', '1.5', '1.3', '1.4'],
      ['1.4', '1.5', '1.6', '1.7'],
    ],
    [
      'children with their parents',
      'p2',
      ['1.1', '1.1.1', '1.3', '1.3.1', '1.3.4', '1.4', '1.4.1'],
      ['1.1', '1.1.1', '1.2', '1.2.1', '1.2.4', '1.3', '1.3.1'],
    ],
    [
      'only the children, from the first of them',
      'p1',
      ['1.1', '1.1.2', '1.1.3', '1.2'],
      ['1.1', '1.1.1', '1.1.2', '1.2'],
    ],
    [
      'only its own series',
      'p1',
      ['1.1', '1.3', '2.1', '2.3', 'n.4'],
      ['1.1', '1.2', '2.1', '2.3', 'n.4'],
    ],
    [
      'variants on one number',
      'p1',
      ['n.1', 'n.3@toh1', 'n.3@toh2', 'n.4'],
      ['n.1', 'n.2', 'n.2', 'n.3'],
    ],
    [
      'around unlabelled rows',
      'p2',
      ['1.1', '', '1.3', '', '1.4'],
      ['1.1', '', '1.2', '', '1.3'],
    ],
    [
      'from a series with nothing before it',
      'p0',
      ['1.3', '1.5'],
      ['1.3', '1.4'],
    ],
    [
      'variants from the second of them',
      'p3',
      ['n.1', 'n.3@toh1', 'n.3.1', 'n.3@toh2', 'n.4'],
      ['n.1', 'n.2', 'n.2.1', 'n.2', 'n.3'],
    ],
    [
      'a duplicate for the same text, leaving the one before it',
      'p2',
      ['n.1', 'n.3@toh1', 'n.3@toh1', 'n.4'],
      ['n.1', 'n.3', 'n.4', 'n.5'],
    ],
    [
      'variants apart from a duplicate of one of them',
      'p1',
      ['n.1', 'n.3@toh1', 'n.3@toh2', 'n.3@toh1', 'n.3@toh2'],
      ['n.1', 'n.2', 'n.2', 'n.3', 'n.3'],
    ],
    ...['p3', 'p4'].map((uuid): [string, string, string[], string[]] => [
      `a duplicated pair of variants from ${uuid}`,
      uuid,
      ['n.1', 'n.3@toh1', 'n.3@toh2', 'n.3@toh1', 'n.3@toh2'],
      ['n.1', 'n.3', 'n.3', 'n.4', 'n.4'],
    ]),
    [
      'after a number that reads as hex',
      'p1',
      ['1.0x', '1.4'],
      ['1.0x', '1.1'],
    ],
    [
      'past a label no number can follow',
      'p2',
      ['1.1', '1.foo', '1.4', '1.5'],
      ['1.1', '1.foo', '1.2', '1.3'],
    ],
    ['after a label named by hand', 'p1', ['1.2a', '1.4'], ['1.2a', '1.3']],
  ])('closes %s', (_, uuid, before, expected) => {
    expect(after(rows(...before), uuid)).toEqual(expected);
  });

  it('changes nothing where the numbering is right', () => {
    expect(renumberSeries(rows('1.1', '1.2', '1.3'), 'p1')?.changes).toEqual(
      [],
    );
  });

  it('refuses a passage with no number', () => {
    expect(renumberSeries(rows('1.1', '1.2a'), 'p1')).toBeNull();
    expect(renumberSeries(rows('1.1', ''), 'p1')).toBeNull();
    expect(isNumbered('n.4')).toBe(true);
    expect(isNumbered('1.')).toBe(false);
  });
});

describe('seriesReachesPast', () => {
  it('wants more only where the ends of the series are not loaded', () => {
    const list = rows('1.3', '1.3.1', '1.4', '2.1');
    expect(seriesReachesPast(list, 'p0')).toEqual({
      before: true,
      after: false,
    });
    expect(seriesReachesPast(list, 'p2')).toEqual({
      before: false,
      after: false,
    });
    expect(seriesReachesPast(list, 'p3')).toEqual({
      before: false,
      after: true,
    });
  });
});
