import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { need, type Command, type Flags, type Io } from '../../command';
import { authorityCandidates } from '../../glossary/candidates';

const USAGE = `eft glossary candidates <library-dir> <entries.json> <out-dir> [--work <work uuid>]

Finds the existing authorities that new glossary entries could be linked to.

<library-dir> holds an unpacked glossary.library layer: entries.tsv and
authorities.tsv. <entries.json> is a JSON array of the entries being added,
each { id, names: [{ language, content }], definition? }, names as
apply-work-edits takes them (en, Bo-Ltn, Sa-Ltn; Tibetan script as bo is
converted to Wylie). --work is the work they are being added to: its own
published entries are left out, so every candidate is one other works use.

Writes <out-dir>/candidates.json, one item per entry in input order, with a
status (single, several, partial or none) and every candidate, and
<out-dir>/summary.json with the count per status, which it also prints.`;

function run(args: string[], flags: Flags, io: Io): number {
  need(args, 3, 'glossary candidates', USAGE);
  const [dir, entriesPath, out] = args;
  const work = flags.get('work');
  if (work === true || work === '') throw new Error('--work needs a value.');
  const entries = JSON.parse(readFileSync(entriesPath, 'utf8'));
  if (!Array.isArray(entries))
    throw new Error(`${entriesPath} must hold a JSON array.`);
  const { results, summary } = authorityCandidates(dir, entries, work);
  mkdirSync(out, { recursive: true });
  writeFileSync(
    join(out, 'candidates.json'),
    `${JSON.stringify(results, null, 2)}\n`,
  );
  writeFileSync(
    join(out, 'summary.json'),
    `${JSON.stringify(summary, null, 2)}\n`,
  );
  io.stdout(`${JSON.stringify(summary)}\n`);
  return 0;
}

/** `eft glossary candidates`: candidate authorities for new glossary entries. */
export const candidatesCommand: Command = {
  name: 'candidates',
  summary: 'Candidate authorities for new glossary entries.',
  usage: USAGE,
  run,
};
