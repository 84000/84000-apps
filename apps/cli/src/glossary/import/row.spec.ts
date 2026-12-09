import type { Table } from '../table/read';
import { checkMapping, type Mapping } from './mapping';
import { parseRow } from './row';

const tableOf = (headers: string[], ...rows: string[][]): Table => ({
  file: 't.csv',
  format: 'csv',
  tables: [],
  chosen: 1,
  headerRow: 1,
  headers,
  rows: rows.map((cells, i) => ({ row: i + 2, cells })),
});

describe('parseRow', () => {
  const headers = [
    'Tibetan',
    'Wylie',
    'Sanskrit',
    'English',
    'Alternatives',
    'Definition',
    'Chinese',
  ];
  const mapping = (extra: Partial<Mapping> = {}) =>
    checkMapping(
      {
        columns: [
          { column: 1, header: 'Tibetan', field: 'tibetan' },
          { column: 2, header: 'Wylie', field: 'wylie' },
          { column: 3, header: 'Sanskrit', field: 'sanskrit' },
          { column: 4, header: 'English', field: 'english' },
          { column: 5, header: 'Alternatives', field: 'alternatives' },
          { column: 6, header: 'Definition', field: 'definition' },
          { column: 7, header: 'Chinese', field: 'other', language: 'zh' },
        ],
        ...extra,
      },
      tableOf(headers),
    );
  const parse = (cells: string[], m = mapping()) =>
    parseRow({ row: 7, cells }, m);

  it('builds names in order with marks, and the definition as text', () => {
    const r = parse([
      'སེམས།; ཡིད།',
      'sems (AS); yid',
      'citta (RP), manas',
      'mind',
      'heart; mind',
      'The mind.\nSecond.',
      '心',
    ]);
    expect(r.problems).toEqual([]);
    expect(r.names).toEqual([
      { language: 'en', content: 'mind', termType: 'translationMain' },
      { language: 'en', content: 'heart', termType: 'translationAlternative' },
      {
        language: 'Bo-Ltn',
        content: 'sems',
        contentTransformed: 'སེམས།',
        attestation: 'attestedSource',
      },
      { language: 'Bo-Ltn', content: 'yid', contentTransformed: 'ཡིད།' },
      {
        language: 'Sa-Ltn',
        content: 'citta',
        attestation: 'reconstructedPhonetic',
      },
      { language: 'Sa-Ltn', content: 'manas' },
      { language: 'zh', content: '心' },
    ]);
    expect(r.definition).toBe('The mind.\nSecond.');
  });

  it('reads Wylie from Tibetan script when no Wylie is given', () => {
    const r = parse(['སེམས།', '', '', 'mind', '', '', '']);
    expect(r.names[1]).toEqual({
      language: 'Bo-Ltn',
      content: 'sems',
      contentTransformed: 'སེམས།',
    });
  });

  it('flags a row with no English, or no Tibetan', () => {
    expect(parse(['', 'sems', '', '', '', '', '']).problems).toEqual([
      'no English',
    ]);
    expect(parse(['', '', 'citta', 'mind', '', '', '']).problems).toEqual([
      'no Tibetan',
    ]);
  });

  it('flags an attestation mark it cannot read, on Sanskrit or Wylie', () => {
    expect(parse(['', 'sems', '*citta', 'mind', '', '', '']).problems).toEqual([
      'can\'t read the attestation mark "*" on "citta"',
    ]);
    expect(
      parse(['', 'sems (maybe)', '', 'mind', '', '', '']).problems,
    ).toEqual(['can\'t read the attestation mark "maybe" on "sems"']);
    const starred = mapping({ marks: { '*': 'reconstructedSemantic' } });
    expect(
      parse(['', 'sems', '*citta', 'mind', '', '', ''], starred).names[2],
    ).toEqual({
      language: 'Sa-Ltn',
      content: 'citta',
      attestation: 'reconstructedSemantic',
    });
  });

  it('flags Tibetan and Wylie lists that cannot be paired', () => {
    expect(
      parse(['སེམས།', 'sems; yid', '', 'mind', '', '', '']).problems,
    ).toEqual(["1 Tibetan names but 2 Wylie names, so they can't be paired"]);
  });

  it('warns when the Wylie does not spell the Tibetan', () => {
    expect(parse(['ཡིད།', 'sems', '', 'mind', '', '', '']).warnings).toEqual([
      'the Wylie "sems" does not spell the Tibetan "ཡིད།" (read as "yid")',
    ]);
  });

  it('reads an English cell of several lines as the main translation and alternatives', () => {
    const r = parse(['', 'sems', '', 'mind\nheart', 'thought', '', '']);
    expect(
      r.names
        .filter((n) => n.language === 'en')
        .map((n) => [n.content, n.termType]),
    ).toEqual([
      ['mind', 'translationMain'],
      ['heart', 'translationAlternative'],
      ['thought', 'translationAlternative'],
    ]);
    expect(r.warnings).toEqual([
      'the English cell has 2 lines: "mind" is read as the main translation and the rest as alternatives',
    ]);
  });

  it('takes attestations from their own column, one for all or one each', () => {
    const t = tableOf(['English', 'Wylie', 'Sanskrit', 'Attestation']);
    const m = checkMapping(
      {
        columns: [
          { column: 1, header: 'English', field: 'english' },
          { column: 2, header: 'Wylie', field: 'wylie' },
          { column: 3, header: 'Sanskrit', field: 'sanskrit' },
          { column: 4, header: 'Attestation', field: 'attestation' },
        ],
      },
      t,
    );
    const sanskrit = (cells: string[]) =>
      parseRow({ row: 2, cells }, m).names.filter(
        (n) => n.language === 'Sa-Ltn',
      );
    expect(sanskrit(['mind', 'sems', 'citta, manas', 'AD'])).toEqual([
      {
        language: 'Sa-Ltn',
        content: 'citta',
        attestation: 'attestedDictionary',
      },
      {
        language: 'Sa-Ltn',
        content: 'manas',
        attestation: 'attestedDictionary',
      },
    ]);
    expect(sanskrit(['mind', 'sems', 'citta, manas (RS)', 'AD, SU'])).toEqual([
      {
        language: 'Sa-Ltn',
        content: 'citta',
        attestation: 'attestedDictionary',
      },
      {
        language: 'Sa-Ltn',
        content: 'manas',
        attestation: 'reconstructedSemantic',
      },
    ]);
    // a blank slot keeps its place
    expect(sanskrit(['mind', 'sems', 'citta; manas', '; AS'])).toEqual([
      { language: 'Sa-Ltn', content: 'citta' },
      { language: 'Sa-Ltn', content: 'manas', attestation: 'attestedSource' },
    ]);
    expect(
      parseRow({ row: 2, cells: ['mind', 'sems', 'citta', 'AD, SU'] }, m)
        .problems,
    ).toEqual(["2 attestations for 1 Sanskrit names, so they can't be paired"]);
    // a trailing separator is not a slot
    expect(sanskrit(['mind', 'sems', 'citta', 'AS;'])).toEqual([
      { language: 'Sa-Ltn', content: 'citta', attestation: 'attestedSource' },
    ]);
  });

  it('lower-cases title-case Wylie, but keeps case that spells a letter', () => {
    const wylie = (cell: string) =>
      parse(['', cell, '', 'mind', '', '', '']).names.find(
        (n) => n.language === 'Bo-Ltn',
      );
    expect(wylie('Rgyal po')).toEqual({
      language: 'Bo-Ltn',
      content: 'rgyal po',
    });
    expect(wylie('Ta')).toMatchObject({ content: 'Ta' });
  });
});
