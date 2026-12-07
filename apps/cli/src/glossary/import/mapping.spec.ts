import type { Table } from '../table/read';
import { readMark, splitMark } from './attestation';
import { checkMapping, proposeMapping, type Mapping } from './mapping';

const tableOf = (headers: string[], ...rows: string[][]): Table => ({
  file: 't.csv',
  format: 'csv',
  tables: [],
  chosen: 1,
  headerRow: 1,
  headers,
  rows: rows.map((cells, i) => ({ row: i + 2, cells })),
});

describe('attestation marks', () => {
  it('reads values, labels and two-letter codes', () => {
    expect(readMark('attestedSource')).toBe('attestedSource');
    expect(readMark('Attested Source')).toBe('attestedSource');
    expect(readMark('RP')).toBe('reconstructedPhonetic');
    expect(readMark('su')).toBe('sourceUnspecified');
    expect(readMark('?')).toBeNull();
    expect(readMark('*')).toBeNull();
  });

  it('reads marks a mapping adds', () => {
    expect(readMark('*', { '*': 'reconstructedSemantic' })).toBe(
      'reconstructedSemantic',
    );
  });

  it('splits a trailing or leading mark from a name', () => {
    expect(splitMark('kleśa (AS)')).toEqual({ content: 'kleśa', mark: 'AS' });
    expect(splitMark('kleśa [Attested Source]')).toEqual({
      content: 'kleśa',
      mark: 'Attested Source',
    });
    expect(splitMark('*kleśa')).toEqual({ content: 'kleśa', mark: '*' });
    expect(splitMark('kleśa')).toEqual({ content: 'kleśa', mark: null });
  });
});

describe('proposeMapping', () => {
  it('maps the usual headers and names the rest unmapped', () => {
    const t = tableOf(
      [
        'Tibetan',
        'Wylie',
        'Sanskrit',
        'Skt source',
        'English',
        'Alt. translations',
        'Definition',
        'Chinese',
        'Notes',
      ],
      [
        'སེམས།',
        'sems',
        'citta',
        'AS',
        'mind',
        'heart',
        'The mind.',
        '心',
        'check',
      ],
    );
    expect(
      proposeMapping(t).columns.map((c) => [c.header, c.field, c.language]),
    ).toEqual([
      ['Tibetan', 'tibetan', undefined],
      ['Wylie', 'wylie', undefined],
      ['Sanskrit', 'sanskrit', undefined],
      ['Skt source', 'attestation', undefined],
      ['English', 'english', undefined],
      ['Alt. translations', 'alternatives', undefined],
      ['Definition', 'definition', undefined],
      ['Chinese', 'other', 'zh'],
      ['Notes', null, undefined],
    ]);
  });

  it('reads a Tibetan column of Latin text as Wylie, and maps a field once', () => {
    const t = tableOf(
      ['Tibetan', 'English', 'Translation'],
      ['sems', 'mind', 'mind'],
    );
    expect(proposeMapping(t).columns.map((c) => c.field)).toEqual([
      'wylie',
      'english',
      null,
    ]);
  });

  it('maps an empty Tibetan column to script, beside a Wylie column', () => {
    const t = tableOf(['Tibetan', 'Wylie', 'English'], ['', 'sems', 'mind']);
    expect(proposeMapping(t).columns.map((c) => c.field)).toEqual([
      'tibetan',
      'wylie',
      'english',
    ]);
  });

  it('reads headers without their diacritics, and Sanskrit (attested) as Sanskrit', () => {
    const t = tableOf(
      ['English', 'Wylie', 'Sanskrit (attested)', 'Attestation', 'Pāli'],
      ['mind', 'sems', 'citta', 'AS', 'citta'],
    );
    expect(proposeMapping(t).columns.map((c) => [c.field, c.language])).toEqual(
      [
        ['english', undefined],
        ['wylie', undefined],
        ['sanskrit', undefined],
        ['attestation', undefined],
        ['other', 'Pi-Ltn'],
      ],
    );
  });

  it('gives each column up to three short samples', () => {
    const long = 'x'.repeat(200);
    const t = tableOf(['English'], ['a'], [''], ['b'], [long], ['c']);
    const [column] = proposeMapping(t).columns;
    expect(column.samples).toEqual(['a', 'b', `${'x'.repeat(80)}…`]);
  });
});

describe('checkMapping', () => {
  const t = tableOf(['English', 'Wylie', 'Notes'], ['mind', 'sems', '']);
  const map = (columns: Mapping['columns'], marks = {}): Mapping => ({
    columns,
    marks,
  });

  it('fills in columns the mapping leaves out as unmapped', () => {
    const checked = checkMapping(
      map([
        { column: 1, header: 'English', field: 'english' },
        { column: 2, header: 'Wylie', field: 'wylie' },
      ]),
      t,
    );
    expect(checked.columns[2]).toEqual({
      column: 3,
      header: 'Notes',
      field: null,
    });
  });

  it('refuses a mapping that does not fit the table, with every reason', () => {
    expect(() =>
      checkMapping(
        map(
          [
            { column: 1, header: 'Wylie', field: 'wylie' },
            { column: 2, header: 'Wylie', field: 'wylie' },
            { column: 3, header: 'Notes', field: 'other' },
            { column: 4, header: 'X', field: 'english' },
          ],
          { '*': 'starred' },
        ),
        t,
      ),
    ).toThrow(
      /Column 1 is "English".*\n.*give its language.*\n.*Column 4 is not in the table.*\n.*More than one column maps to wylie.*\n.*No column maps to english.*\n.*"starred" is not an attestation/s,
    );
  });
});
