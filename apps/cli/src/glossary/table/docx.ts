import { readZip } from '../../docx/zip';
import { elements, parseXml, textOf, type XmlElement } from '../../docx/xml';

/** Elements whose text is not part of the document as it reads. */
const HIDDEN = new Set([
  'w:del',
  'w:moveFrom',
  'w:instrText',
  'w:delInstrText',
  'w:rPr',
  'w:pPr',
  'w:tcPr',
  'w:trPr',
  'w:tblPr',
  'w:tblGrid',
]);

/** Text of `el` with tracked deletions left out and insertions kept. */
function text(el: XmlElement): string {
  let out = '';
  for (const child of el.children) {
    if (typeof child === 'string') continue;
    const name = child.name;
    if (HIDDEN.has(name)) continue;
    if (name === 'w:t') out += textOf(child);
    else if (name === 'w:tab') out += ' ';
    else if (name === 'w:br' || name === 'w:cr') out += '\n';
    else if (name === 'w:noBreakHyphen') out += '-';
    else if (name === 'w:softHyphen') out += '­';
    else if (name === 'w:p') out += `${text(child)}\n`;
    else out += text(child);
  }
  return out;
}

/** Cells of a table row, each spanned cell followed by empty ones. */
function rowCells(tr: XmlElement): string[] {
  const cells: string[] = [];
  // Grid columns the row skips before its first cell stay empty.
  const rowProps = elements(tr, 'w:trPr')[0];
  const before = rowProps ? elements(rowProps, 'w:gridBefore')[0] : undefined;
  for (let i = 0; i < Number(before?.attrs['w:val'] ?? 0); i++) cells.push('');
  const visit = (el: XmlElement) => {
    for (const child of elements(el)) {
      if (child.name === 'w:tc') {
        const props = elements(child, 'w:tcPr')[0];
        const span = props ? elements(props, 'w:gridSpan')[0] : undefined;
        const merge = props ? elements(props, 'w:vMerge')[0] : undefined;
        const continued = merge && merge.attrs['w:val'] !== 'restart';
        cells.push(continued ? '' : text(child).trim());
        const n = Number(span?.attrs['w:val'] ?? 1);
        for (let i = 1; i < n; i++) cells.push('');
      } else if (child.name === 'w:sdt' || child.name === 'w:sdtContent') {
        visit(child);
      } else if (child.name === 'w:customXml') visit(child);
    }
  };
  visit(tr);
  return cells;
}

/** Rows of a table, as cell text. */
function tableRows(tbl: XmlElement): string[][] {
  const rows: string[][] = [];
  const visit = (el: XmlElement) => {
    for (const child of elements(el)) {
      if (child.name === 'w:tr') rows.push(rowCells(child));
      else if (child.name === 'w:sdt' || child.name === 'w:sdtContent')
        visit(child);
      else if (child.name === 'w:customXml') visit(child);
    }
  };
  visit(tbl);
  return rows;
}

/** Top-level tables of `el`, in document order (tables nested in cells are cell text). */
function tables(el: XmlElement, out: XmlElement[] = []): XmlElement[] {
  for (const child of elements(el)) {
    if (child.name === 'w:tbl') out.push(child);
    else if (!HIDDEN.has(child.name)) tables(child, out);
  }
  return out;
}

/** Every table of a .docx file's body, as rows of cell text. */
export function readDocxTables(data: Buffer): string[][][] {
  const zip = readZip(data);
  const document = zip.get('word/document.xml');
  if (!document) throw new Error('Not a .docx file: no word/document.xml.');
  return tables(parseXml(document.toString('utf8'))).map(tableRows);
}
