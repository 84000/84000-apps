import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { need, type Command, type Flags, type Io } from '../../command';
import { compareRows } from '../../glossary/import/compare';
import type { StoredEntry } from '../../glossary/import/entry-diff';
import { checkMapping, type Mapping } from '../../glossary/import/mapping';
import { renderReport } from '../../glossary/import/report';
import { parseRow } from '../../glossary/import/row';
import type { Table } from '../../glossary/table/read';

const USAGE = `eft glossary compare <table-dir> <snapshot-tree> <out-dir> [--mapping <mapping.json>]

Classifies each row of a table read by \`eft glossary table\` against the
work's draft glossary: new, update (only the fields that differ), unchanged,
or flagged with its reasons (no English, no Tibetan, an attestation mark it
can't read, matching several entries, matching only by English, or another
row matching the same entry). Entries no row matches are listed, never
deleted.

<table-dir> holds table.json and, unless --mapping names another, the
confirmed mapping.json. <snapshot-tree> is the work's unpacked draft snapshot
(the folder holding manifest.json and raw/glossary.jsonl), in format 3 or
later.

Writes <out-dir>/comparison.json (every row and its result),
<out-dir>/report.md (flagged rows first, then the counts, the new and updated
rows and the entries not in the table), <out-dir>/new-entries.json (the new
rows as \`eft glossary candidates\` takes them, each id its row number) and
<out-dir>/summary.json, which it also prints.`;

const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8'));

/** The work's stored entries; refuses a published or older-format snapshot. */
function readEntries(tree: string): {
  workUuid: string;
  entries: StoredEntry[];
} {
  const manifestPath = join(tree, 'manifest.json');
  const path = join(tree, 'raw', 'glossary.jsonl');
  if (!existsSync(manifestPath) || !existsSync(path))
    throw new Error(
      `${tree} is not an unpacked work snapshot: give the folder holding manifest.json and raw/glossary.jsonl.`,
    );
  const manifest = readJson<{
    workUuid?: string;
    source?: string;
    formatVersion?: number;
  }>(manifestPath);
  if (manifest.source !== 'draft' || (manifest.formatVersion ?? 0) < 3)
    throw new Error(
      `${tree} is a ${manifest.source ?? 'unknown'} snapshot in format ${manifest.formatVersion ?? '?'}: compare needs the work's draft snapshot in format 3 or later. Download it again.`,
    );
  if (!manifest.workUuid) throw new Error(`${manifestPath} names no work.`);
  const entries = readFileSync(path, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as StoredEntry);
  if (entries.some((e) => !Array.isArray(e.names)))
    throw new Error(`${path} has entries without names: download it again.`);
  return { workUuid: manifest.workUuid, entries };
}

function run(args: string[], flags: Flags, io: Io): number {
  need(args, 3, 'glossary compare', USAGE);
  const [tableDir, tree, out] = args;
  const mappingPath = flags.get('mapping');
  if (mappingPath === true) throw new Error('--mapping needs a value.');
  const table = readJson<Table>(join(tableDir, 'table.json'));
  const mapping = checkMapping(
    readJson<Mapping>(mappingPath ?? join(tableDir, 'mapping.json')),
    table,
  );
  const { workUuid, entries } = readEntries(tree);
  const rows = table.rows.map((r) => parseRow(r, mapping));
  const comparison = compareRows(rows, entries);
  const newEntries = comparison.rows
    .filter((r) => r.status === 'new' && r.create)
    .map((r) => ({
      id: r.row,
      names: r.create?.names,
      definition: r.create?.definition ?? null,
    }));
  mkdirSync(out, { recursive: true });
  const write = (name: string, value: unknown) =>
    writeFileSync(join(out, name), `${JSON.stringify(value, null, 2)}\n`);
  write('comparison.json', {
    workUuid,
    file: table.file,
    unmapped: mapping.columns
      .filter((c) => c.field === null)
      .map((c) => c.header),
    ...comparison,
  });
  write('new-entries.json', newEntries);
  write('summary.json', comparison.summary);
  writeFileSync(
    join(out, 'report.md'),
    renderReport(comparison, basename(table.file)),
  );
  io.stdout(`${JSON.stringify(comparison.summary)}\n`);
  return 0;
}

/** \`eft glossary compare\`: classify a table's rows against a work's glossary. */
export const compareCommand: Command = {
  name: 'compare',
  summary: "Classify a table's rows against a work's draft glossary.",
  usage: USAGE,
  run,
};
