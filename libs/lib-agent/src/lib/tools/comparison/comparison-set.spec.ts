import { z } from 'zod';
import { checkComparisonSet, comparisonSetShape } from './comparison-set';

jest.mock('@eightyfourthousand/data-access', () => ({
  FOLIO_SIDES: ['a', 'b', 'xa', 'xb'],
}));

const columns = [
  { id: 'bo', label: 'Tibetan' },
  { id: 'en', label: 'English' },
];
const folio = { toh: 'toh44', folio: 105, side: 'b' };
const options = (...ids: string[]) =>
  ids.map((id) => ({ id, text: `Text ${id}` }));
const item = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  cells: { bo: { text: 'བཀྲ་ཤིས།' }, en: { text: 'Auspicious' } },
  ...extra,
});
const set = (extra: Record<string, unknown> = {}) => ({
  columns,
  items: [item('i1')],
  ...extra,
});

const problemsOf = (input: unknown) => {
  const checked = checkComparisonSet(input);
  return checked.ok ? [] : checked.problems;
};

describe('checkComparisonSet', () => {
  it('accepts every kind of cell, fields, actions, diff and a suggestion', () => {
    const checked = checkComparisonSet(
      set({
        title: 'Glossary',
        diff: ['bo', 'en'],
        editable: ['en'],
        actions: [
          { id: 'approve', label: 'Approve' },
          { id: 'drop', label: 'Drop' },
        ],
        items: [
          item('i1', {
            label: 'First',
            note: 'A note',
            fields: [{ label: 'Type', value: 'term' }],
            suggestion: { action: 'approve', option: 'b', reason: 'Closer' },
            cells: {
              bo: { folio, label: 'Degé F.105.b' },
              en: { options: options('a', 'b') },
            },
          }),
          item('i2', { cells: { en: { text: 'Only one', marks: ['one'] } } }),
        ],
      }),
    );
    expect(checked.ok).toBe(true);
  });

  it('accepts a single column', () => {
    expect(
      checkComparisonSet({
        columns: [columns[0]],
        items: [{ id: 'i1', cells: { bo: { text: 'ཀ' } } }],
      }).ok,
    ).toBe(true);
  });

  it('treats a null optional field as absent', () => {
    const input = {
      title: null,
      diff: null,
      editable: null,
      actions: null,
      items: [
        {
          id: 'i1',
          label: null,
          note: null,
          fields: null,
          suggestion: null,
          cells: {
            bo: { folio: { ...folio, volume: null }, text: null, label: null },
            en: { text: 'x', marks: null, options: null },
          },
        },
      ],
      columns,
    };
    expect(z.object(comparisonSetShape).safeParse(input).success).toBe(true);
    expect(checkComparisonSet(input).ok).toBe(true);
  });

  it('names every rule problem it finds at once', () => {
    const problems = problemsOf(
      set({
        columns: [...columns, columns[0]],
        items: [item('i1'), item('i1')],
      }),
    );
    expect(problems).toEqual([
      'Column ids must be unique: "bo".',
      'Item ids must be unique: "i1".',
    ]);
  });

  it.each([
    ['no items', set({ items: [] }), /items/],
    [
      'more than 50 items',
      set({ items: Array.from({ length: 51 }, (_, i) => item(`i${i}`)) }),
      /items/,
    ],
    ['no columns', set({ columns: [] }), /columns/],
    [
      'more than 4 columns',
      set({
        columns: ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, label: id })),
      }),
      /columns/,
    ],
    [
      'two columns sharing an id',
      set({ columns: [columns[0], { id: 'bo', label: 'Other' }] }),
      /Column ids must be unique: "bo"/,
    ],
    [
      'two items sharing an id',
      set({ items: [item('i1'), item('i1')] }),
      /Item ids must be unique: "i1"/,
    ],
    [
      'an item with no cells',
      set({ items: [item('i1', { cells: {} })] }),
      /Item "i1" has no cells/,
    ],
    [
      'a cell keyed by an unknown column',
      set({ items: [item('i1', { cells: { fr: { text: 'x' } } })] }),
      /Item "i1", cell "fr" is keyed by an id that is not a column/,
    ],
    [
      'a cell with no kind',
      set({ items: [item('i1', { cells: { bo: { label: 'x' } } })] }),
      /cell "bo" needs exactly one of text, folio and options; it has none/,
    ],
    [
      'a cell with two kinds',
      set({ items: [item('i1', { cells: { bo: { text: 'x', folio } } })] }),
      /it has text and folio/,
    ],
    [
      'two options cells in one item',
      set({
        items: [
          item('i1', {
            cells: {
              bo: { options: options('a', 'b') },
              en: { options: options('a', 'b') },
            },
          }),
        ],
      }),
      /Item "i1" has more than one options cell/,
    ],
    [
      'one option',
      set({
        items: [item('i1', { cells: { en: { options: options('a') } } })],
      }),
      /options/,
    ],
    [
      'six options',
      set({
        items: [
          item('i1', {
            cells: { en: { options: options('a', 'b', 'c', 'd', 'e', 'f') } },
          }),
        ],
      }),
      /options/,
    ],
    [
      'two options sharing an id',
      set({
        items: [item('i1', { cells: { en: { options: options('a', 'a') } } })],
      }),
      /cell "en" has options sharing an id: "a"/,
    ],
    [
      'diff naming one column twice',
      set({ diff: ['bo', 'bo'] }),
      /diff must name two different columns/,
    ],
    [
      'diff naming an unknown column',
      set({ diff: ['bo', 'fr'] }),
      /diff must name two different columns/,
    ],
    ['diff naming one column', set({ diff: ['bo'] }), /diff/],
    [
      'editable naming an unknown column',
      set({ editable: ['fr'] }),
      /editable names "fr", which is not a column/,
    ],
    [
      'more than 6 actions',
      set({
        actions: Array.from({ length: 7 }, (_, i) => ({
          id: `a${i}`,
          label: `A${i}`,
        })),
      }),
      /actions/,
    ],
    [
      'two actions sharing an id',
      set({
        actions: [
          { id: 'keep', label: 'Keep' },
          { id: 'keep', label: 'Keep too' },
        ],
      }),
      /Action ids must be unique: "keep"/,
    ],
    [
      'more than 20 fields',
      set({
        items: [
          item('i1', {
            fields: Array.from({ length: 21 }, () => ({
              label: 'l',
              value: 'v',
            })),
          }),
        ],
      }),
      /fields/,
    ],
    [
      'a suggestion naming an undeclared action',
      set({ items: [item('i1', { suggestion: { action: 'keep' } })] }),
      /Item "i1" suggests action "keep", which the set does not declare/,
    ],
    [
      'a suggestion naming an option the item lacks',
      set({ items: [item('i1', { suggestion: { option: 'z' } })] }),
      /Item "i1" suggests option "z", which it does not have/,
    ],
    [
      'a folio given by uuid',
      set({
        items: [item('i1', { cells: { bo: { folio: { folioUuid: 'x' } } } })],
      }),
      /folio/,
    ],
  ])('refuses %s, naming the problem', (_, input, problem) => {
    expect(problemsOf(input).join(' ')).toMatch(problem);
  });
});
