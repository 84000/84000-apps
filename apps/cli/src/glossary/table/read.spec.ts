import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { zip } from '../../docx/zip.fixture';
import { parseDelimited } from './csv';
import { readTable } from './read';
import { columnIndex } from './xlsx';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'glossary-table-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const file = (name: string, data: string | Buffer) => {
  const path = join(dir, name);
  writeFileSync(path, data);
  return path;
};

const W =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const run = (text: string) =>
  `<w:r><w:t xml:space="preserve">${text}</w:t></w:r>`;
const cell = (...paragraphs: string[]) =>
  `<w:tc>${paragraphs.map((p) => `<w:p>${p}</w:p>`).join('')}</w:tc>`;
const row = (...cells: string[]) => `<w:tr>${cells.join('')}</w:tr>`;
const table = (...rows: string[]) =>
  `<w:tbl><w:tblPr/>${rows.join('')}</w:tbl>`;
const docx = (...blocks: string[]) =>
  zip({
    '[Content_Types].xml': '<Types/>',
    'word/document.xml': `<?xml version="1.0"?><w:document ${W}><w:body>${blocks.join('')}</w:body></w:document>`,
  });

describe('csv', () => {
  it('reads quoted fields with delimiters, quotes and line breaks', () => {
    expect(parseDelimited('﻿a,b\r\n"x, y","say ""hi""\nthere"\n')).toEqual([
      ['a', 'b'],
      ['x, y', 'say "hi"\nthere'],
    ]);
  });

  it('detects a semicolon or tab delimiter from the header line', () => {
    expect(parseDelimited('a;b;c\n1;2;3')).toEqual([
      ['a', 'b', 'c'],
      ['1', '2', '3'],
    ]);
    expect(parseDelimited('a\tb\tc, d\n1\t2\t3')).toEqual([
      ['a', 'b', 'c, d'],
      ['1', '2', '3'],
    ]);
  });

  it('refuses an unclosed quote', () => {
    expect(() => parseDelimited('a\n"open')).toThrow(/not closed/);
  });

  it('reads a .csv file into a header and numbered rows, skipping empty and repeated header rows', () => {
    const t = readTable(
      file('g.csv', 'English,Wylie\nmind,sems\n,\nEnglish,Wylie\nbody , lus\n'),
    );
    expect(t.format).toBe('csv');
    expect(t.headers).toEqual(['English', 'Wylie']);
    expect(t.rows).toEqual([
      { row: 2, cells: ['mind', 'sems'] },
      { row: 5, cells: ['body', 'lus'] },
    ]);
  });

  it('names a blank header by its column and pads short rows', () => {
    const t = readTable(file('g.tsv', 'English\t\nmind\tsems\tx\nbody'));
    expect(t.headers).toEqual(['English', '(column 2)', '(column 3)']);
    expect(t.rows[1].cells).toEqual(['body', '', '']);
  });

  it('honours --header-row', () => {
    const t = readTable(
      file('g.csv', 'Glossary of Toh 1\nEnglish,Wylie\nmind,sems'),
      {
        headerRow: 2,
      },
    );
    expect(t.headers).toEqual(['English', 'Wylie']);
    expect(t.rows).toEqual([{ row: 3, cells: ['mind', 'sems'] }]);
  });

  it('refuses a csv that is not UTF-8', () => {
    // "café" saved as Windows-1252: é is the single byte 0xE9.
    const latin1 = Buffer.from('English,Wylie\ncaf\xe9,sems\n', 'latin1');
    expect(() => readTable(file('g.csv', latin1))).toThrow(/is not UTF-8/);
  });

  it('refuses a format it does not read', () => {
    expect(() => readTable(file('g.pdf', 'x'))).toThrow(
      /\.docx, \.xlsx or \.csv/,
    );
  });
});

describe('docx', () => {
  it('reads the largest table, cells as text with tracked changes applied', () => {
    const data = docx(
      table(row(cell(run('Note')))),
      `<w:p>${run('Glossary')}</w:p>`,
      table(
        row(cell(run('English')), cell(run('Wylie')), cell(run('Definition'))),
        row(
          cell(run('mind')),
          cell(
            `<w:del w:id="1"><w:r><w:delText>sem</w:delText></w:r></w:del><w:ins w:id="2">${run('sems')}</w:ins>`,
          ),
          cell(
            run('First.'),
            `${run('Second')}<w:r><w:tab/></w:r>${run('part.')}`,
          ),
        ),
        row(cell(run('body')), cell(run('lus')), cell()),
      ),
    );
    const t = readTable(file('g.docx', data));
    expect(t.tables.map((c) => [c.index, c.rows])).toEqual([
      [1, 1],
      [2, 3],
    ]);
    expect(t.chosen).toBe(2);
    expect(t.rows).toEqual([
      { row: 2, cells: ['mind', 'sems', 'First.\nSecond part.'] },
      { row: 3, cells: ['body', 'lus', ''] },
    ]);
  });

  it('pads a spanned cell and blanks a continued vertical merge', () => {
    const span = `<w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr><w:p>${run('wide')}</w:p></w:tc>`;
    const merged = `<w:tc><w:tcPr><w:vMerge/></w:tcPr><w:p>${run('again')}</w:p></w:tc>`;
    const t = readTable(
      file(
        'g.docx',
        docx(
          table(
            row(cell(run('A')), cell(run('B')), cell(run('C'))),
            row(span, cell(run('c'))),
            row(merged, cell(run('b')), cell(run('c'))),
          ),
        ),
      ),
    );
    expect(t.rows.map((r) => r.cells)).toEqual([
      ['wide', '', 'c'],
      ['', 'b', 'c'],
    ]);
  });

  it('leaves the grid columns a row skips before its first cell empty', () => {
    const skipped = `<w:tr><w:trPr><w:gridBefore w:val="1"/></w:trPr>${cell(run('b'))}${cell(run('c'))}</w:tr>`;
    const t = readTable(
      file(
        'g.docx',
        docx(
          table(row(cell(run('A')), cell(run('B')), cell(run('C'))), skipped),
        ),
      ),
    );
    expect(t.rows.map((r) => r.cells)).toEqual([['', 'b', 'c']]);
  });

  it('reads the table --table names', () => {
    const t = readTable(
      file(
        'g.docx',
        docx(
          table(row(cell(run('X'))), row(cell(run('1')))),
          table(row(cell(run('Y'))), row(cell(run('2'))), row(cell(run('3')))),
        ),
      ),
      { table: '1' },
    );
    expect(t.headers).toEqual(['X']);
    expect(() =>
      readTable(file('h.docx', docx(table(row(cell(run('X')))))), {
        table: '4',
      }),
    ).toThrow(/No table 4/);
  });
});

describe('xlsx', () => {
  const workbook = (sheets: Record<string, string>, strings: string[]) => {
    const names = Object.keys(sheets);
    const files: Record<string, string> = {
      '[Content_Types].xml': '<Types/>',
      'xl/workbook.xml': `<workbook xmlns:r="r"><sheets>${names
        .map(
          (n, i) =>
            `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`,
        )
        .join('')}</sheets></workbook>`,
      'xl/_rels/workbook.xml.rels': `<Relationships>${names
        .map(
          (_, i) =>
            `<Relationship Id="rId${i + 1}" Target="worksheets/s${i + 1}.xml"/>`,
        )
        .join('')}</Relationships>`,
      'xl/sharedStrings.xml': `<sst>${strings
        .map((s) => `<si><t>${s}</t></si>`)
        .join(
          '',
        )}<si><r><t>rich </t></r><r><t>text</t></r><rPh><t>phonetic</t></rPh></si></sst>`,
    };
    names.forEach((n, i) => {
      files[`xl/worksheets/s${i + 1}.xml`] =
        `<worksheet><sheetData>${sheets[n]}</sheetData></worksheet>`;
    });
    return zip(files);
  };

  it('turns cell references into column indexes', () => {
    expect(columnIndex('A1')).toBe(0);
    expect(columnIndex('Z9')).toBe(25);
    expect(columnIndex('AB12')).toBe(27);
  });

  it('reads shared, rich, inline and number cells, sparse rows and columns', () => {
    const data = workbook(
      {
        Notes: '<row r="1"><c r="A1" t="s"><v>0</v></c></row>',
        Glossary:
          '<row r="1"><c r="A1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row>' +
          '<row r="3"><c r="A3" t="inlineStr"><is><t>mind</t></is></c><c r="B3"><v>12</v></c><c r="C3" t="s"><v>3</v></c></row>' +
          '<row r="4"><c r="A4" t="str"><v>body</v></c></row>',
      },
      ['about', 'English', 'Wylie'],
    );
    const t = readTable(file('g.xlsx', data));
    expect(t.tables.map((c) => c.name)).toEqual(['Notes', 'Glossary']);
    expect(t.chosen).toBe(2);
    expect(t.headers).toEqual(['English', '(column 2)', 'Wylie']);
    expect(t.rows).toEqual([
      { row: 3, cells: ['mind', '12', 'rich text'] },
      { row: 4, cells: ['body', '', ''] },
    ]);
  });

  it('reads a sheet by name', () => {
    const data = workbook(
      {
        One: '<row r="1"><c r="A1" t="s"><v>0</v></c></row><row r="2"><c r="A2" t="s"><v>0</v></c></row>',
        Two: '<row r="1"><c r="A1" t="s"><v>1</v></c></row>',
      },
      ['a', 'b'],
    );
    expect(readTable(file('g.xlsx', data), { table: 'Two' }).headers).toEqual([
      'b',
    ]);
  });

  it('refuses a zip that is not a workbook', () => {
    expect(() => readTable(file('g.xlsx', zip({ a: 'b' })))).toThrow(
      /not an \.xlsx/i,
    );
  });
});
