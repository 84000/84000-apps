import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { parseDelimited } from './csv';
import { readDocxTables } from './docx';
import { readXlsx } from './xlsx';

export type TableFormat = 'docx' | 'xlsx' | 'csv';

/** A table or sheet the file holds, for choosing between them. */
export interface TableChoice {
  /** 1-based, in the file's order. */
  index: number;
  name: string;
  rows: number;
  firstRow: string[];
}

/** One data row: its 1-based row number in the source table and a cell per column. */
export interface TableRow {
  row: number;
  cells: string[];
}

/** The table a glossary is imported from: its header and its data rows. */
export interface Table {
  file: string;
  format: TableFormat;
  tables: TableChoice[];
  /** Index of the table or sheet read. */
  chosen: number;
  /** 1-based row of the header in that table. */
  headerRow: number;
  headers: string[];
  rows: TableRow[];
}

export interface ReadOptions {
  /** 1-based table (.docx) or sheet (.xlsx) index, or a sheet's name. */
  table?: string;
  /** 1-based header row; 1 by default. */
  headerRow?: number;
}

const FORMATS: Record<string, TableFormat> = {
  '.docx': 'docx',
  '.xlsx': 'xlsx',
  '.csv': 'csv',
  '.tsv': 'csv',
  '.txt': 'csv',
};

/** A cell as text: NFC, one kind of line break, trimmed. */
const clean = (cell: string) =>
  cell
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .trim();

const isEmpty = (row: string[]) => row.every((c) => !c);

/** A text file's contents; one that is not UTF-8 is an error, not mojibake. */
function utf8(data: Buffer, path: string): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    throw new Error(
      `${path} is not UTF-8 text. Save it again as "CSV UTF-8" (Excel) or with UTF-8 encoding, then read it again.`,
    );
  }
}

function load(path: string, format: TableFormat) {
  const data = readFileSync(path);
  if (format === 'docx')
    return readDocxTables(data).map((rows, i) => ({
      name: `Table ${i + 1}`,
      rows,
    }));
  if (format === 'xlsx') return readXlsx(data);
  return [
    {
      name: 'Table 1',
      rows: parseDelimited(
        utf8(data, path),
        extname(path).toLowerCase() === '.tsv' ? '\t' : undefined,
      ),
    },
  ];
}

function choose(choices: TableChoice[], wanted?: string): number {
  if (wanted !== undefined) {
    const byName = choices.find((c) => c.name === wanted);
    if (byName) return byName.index;
    const n = Number(wanted);
    if (Number.isInteger(n) && n >= 1 && n <= choices.length) return n;
    throw new Error(
      `No table ${wanted}: the file has ${choices
        .map((c) => `${c.index} (${c.name})`)
        .join(', ')}.`,
    );
  }
  let best = choices[0];
  for (const c of choices) if (c.rows > best.rows) best = c;
  return best.index;
}

/**
 * Read a glossary table from a .docx, .xlsx or .csv/.tsv file. Without a
 * choice it reads the table or sheet with the most rows. Empty rows, and rows
 * repeating the header (a table continued on another page), are left out.
 */
export function readTable(path: string, options: ReadOptions = {}): Table {
  const format = FORMATS[extname(path).toLowerCase()];
  if (!format)
    throw new Error(
      `Can't read ${extname(path) || 'this file'}: give a .docx, .xlsx or .csv file.`,
    );
  const loaded = load(path, format).map((t) => ({
    name: t.name,
    rows: t.rows.map((r) => r.map(clean)),
  }));
  if (loaded.length === 0) throw new Error(`${path} holds no table.`);
  const tables: TableChoice[] = loaded.map((t, i) => ({
    index: i + 1,
    name: t.name,
    rows: t.rows.filter((r) => !isEmpty(r)).length,
    firstRow: t.rows.find((r) => !isEmpty(r)) ?? [],
  }));
  const chosen = choose(tables, options.table);
  const source = loaded[chosen - 1].rows;
  const headerRow = options.headerRow ?? 1;
  const header = source[headerRow - 1];
  if (!header || isEmpty(header))
    throw new Error(`Row ${headerRow} of table ${chosen} is empty.`);
  const width = Math.max(...source.map((r) => r.length));
  const headers = Array.from(
    { length: width },
    (_, i) => header[i] || `(column ${i + 1})`,
  );
  const rows: TableRow[] = [];
  source.forEach((r, i) => {
    if (i < headerRow || isEmpty(r)) return;
    const cells = Array.from({ length: width }, (_, j) => r[j] ?? '');
    if (cells.every((c, j) => c === (header[j] ?? ''))) return;
    rows.push({ row: i + 1, cells });
  });
  return { file: path, format, tables, chosen, headerRow, headers, rows };
}
