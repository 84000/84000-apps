import { readZip } from '../../docx/zip';
import { elements, parseXml, textOf, type XmlElement } from '../../docx/xml';

/** One sheet of a workbook: its name and its rows of cell text. */
export interface Sheet {
  name: string;
  rows: string[][];
}

const part = (zip: Map<string, Buffer>, name: string): XmlElement | null => {
  const data = zip.get(name);
  return data ? parseXml(data.toString('utf8')) : null;
};

/** Every `name` element below `el`, in document order. */
function descendants(el: XmlElement, name: string, out: XmlElement[] = []) {
  for (const child of elements(el)) {
    if (child.name === name) out.push(child);
    else descendants(child, name, out);
  }
  return out;
}

/** A rich or plain string's text, leaving out phonetic runs. */
function stringText(si: XmlElement): string {
  let text = '';
  for (const child of elements(si)) {
    if (child.name === 't') text += textOf(child);
    else if (child.name === 'r')
      for (const t of elements(child, 't')) text += textOf(t);
  }
  return text;
}

/** Zero-based column of a cell reference such as `AB12`. */
export function columnIndex(ref: string): number {
  const letters = /^[A-Z]+/i.exec(ref)?.[0].toUpperCase() ?? '';
  let n = 0;
  for (const c of letters) n = n * 26 + (c.charCodeAt(0) - 64);
  return n - 1;
}

function cellText(c: XmlElement, strings: string[]): string {
  const type = c.attrs['t'];
  if (type === 'inlineStr') {
    const is = elements(c, 'is')[0];
    return is ? stringText(is) : '';
  }
  const v = elements(c, 'v')[0];
  const value = v ? textOf(v) : '';
  if (type === 's') return strings[Number(value)] ?? '';
  if (type === 'b') return value === '1' ? 'TRUE' : 'FALSE';
  return value;
}

function sheetRows(sheet: XmlElement, strings: string[]): string[][] {
  const rows: string[][] = [];
  for (const row of descendants(sheet, 'row')) {
    const at = Number(row.attrs['r']) - 1;
    const index = Number.isInteger(at) && at >= rows.length ? at : rows.length;
    while (rows.length < index) rows.push([]);
    const cells: string[] = [];
    for (const c of elements(row, 'c')) {
      const col = c.attrs['r'] ? columnIndex(c.attrs['r']) : cells.length;
      while (cells.length < col) cells.push('');
      cells[col] = cellText(c, strings);
    }
    rows.push(cells);
  }
  return rows;
}

/** Every sheet of an .xlsx workbook, in workbook order. */
export function readXlsx(data: Buffer): Sheet[] {
  const zip = readZip(data);
  const workbook = part(zip, 'xl/workbook.xml');
  if (!workbook) throw new Error('Not an .xlsx workbook: no xl/workbook.xml.');
  const rels = part(zip, 'xl/_rels/workbook.xml.rels');
  const targets = new Map<string, string>();
  for (const rel of rels ? descendants(rels, 'Relationship') : []) {
    const target = rel.attrs['Target'] ?? '';
    targets.set(
      rel.attrs['Id'],
      target.startsWith('/') ? target.slice(1) : `xl/${target}`,
    );
  }
  const shared = part(zip, 'xl/sharedStrings.xml');
  const strings = shared ? descendants(shared, 'si').map(stringText) : [];
  return descendants(workbook, 'sheet').map((sheet, i) => {
    const id = sheet.attrs['r:id'];
    const path = (id && targets.get(id)) || `xl/worksheets/sheet${i + 1}.xml`;
    const xml = part(zip, path);
    return {
      name: sheet.attrs['name'] ?? `Sheet${i + 1}`,
      rows: xml ? sheetRows(xml, strings) : [],
    };
  });
}
