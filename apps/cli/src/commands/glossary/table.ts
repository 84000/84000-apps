import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  need,
  numberFlag,
  type Command,
  type Flags,
  type Io,
} from '../../command';
import { proposeMapping } from '../../glossary/import/mapping';
import { readTable } from '../../glossary/table/read';

const USAGE = `eft glossary table <file> <out-dir> [--table <n or sheet name>] [--header-row <n>]

Reads a translator's glossary table from a .docx, .xlsx or .csv (.tsv) file
and proposes how its columns map to entry fields: english, alternatives,
tibetan (script), wylie, sanskrit, attestation, other (with a language) and
definition. A column it can't map has field null and is not imported.

Without --table it reads the table (.docx) or sheet (.xlsx) with the most
rows; --header-row is the row holding the column names, 1 by default.

Writes <out-dir>/table.json (the header and every data row, with its row
number) and <out-dir>/mapping.json (the proposed mapping, which the editor
confirms or corrects before \`eft glossary compare\` reads it), and prints the
tables found and the proposed mapping with sample values.`;

function run(args: string[], flags: Flags, io: Io): number {
  need(args, 2, 'glossary table', USAGE);
  const [file, out] = args;
  const table = flags.get('table');
  if (table === true) throw new Error('--table needs a value.');
  const read = readTable(file, {
    table,
    headerRow: numberFlag(flags, 'header-row', 1) || 1,
  });
  const mapping = proposeMapping(read);
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'table.json'), `${JSON.stringify(read, null, 2)}\n`);
  writeFileSync(
    join(out, 'mapping.json'),
    `${JSON.stringify(mapping, null, 2)}\n`,
  );
  io.stdout(
    `${JSON.stringify(
      {
        tables: read.tables.map(({ index, name, rows }) => ({
          index,
          name,
          rows,
        })),
        chosen: read.chosen,
        headerRow: read.headerRow,
        rows: read.rows.length,
        columns: mapping.columns,
      },
      null,
      2,
    )}\n`,
  );
  return 0;
}

/** \`eft glossary table\`: read a glossary table and propose its column mapping. */
export const tableCommand: Command = {
  name: 'table',
  summary: "Read a translator's glossary table and propose its column mapping.",
  usage: USAGE,
  run,
};
