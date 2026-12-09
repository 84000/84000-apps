import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import {
  need,
  numberFlag,
  type Command,
  type Flags,
  type Io,
} from '../../command';
import type { Comparison } from '../../glossary/import/compare';
import {
  buildOps,
  type CandidateItem,
  type Decision,
} from '../../glossary/import/ops';

const USAGE = `eft glossary import-ops <compare-dir> <out-dir> [--decisions <decisions.json>] [--candidates <candidates.json>] [--max-ops <n>] [--max-chars <n>]

Turns an approved import into batches of apply-work-edits ops: an
upsert-glossary-entry for each new row, with the authority the editor
decided, and a patch-glossary-entry for each update, setting only the fields
that differ and expecting their stored values.

<compare-dir> is \`eft glossary compare\`'s output. --decisions is a JSON
object by row number: an authority uuid, "new", "new:<label>" (rows with the
same label share one new authority), "skip", or { "new": { "headword",
"headwordLanguage" }, "share"?: "<label>" }. "skip" leaves out an update as
well. New rows need a decision; one without is not written. --candidates is
\`eft glossary candidates\`' candidates.json, whose newAuthority headwords
"new" uses; without it, "new" proposes the headword the same way, from the
row's Sanskrit, else its Wylie, else its English.

A batch closes at --max-ops ops (50) or when its dry run would come to more
than --max-chars characters (40000) by estimate; a batch whose one op is
estimated past it is listed as oversized. Writes
<out-dir>/ops-001.json and so on, each { workUuid, rows, ops }, and
<out-dir>/plan.json (the batches, rows left undecided or skipped, and the
entries whose matching mode is marked), and prints the plan's counts.`;

const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8'));

function run(args: string[], flags: Flags, io: Io): number {
  need(args, 2, 'glossary import-ops', USAGE);
  const [compareDir, out] = args;
  const path = (name: string) => {
    const v = flags.get(name);
    if (v === true) throw new Error(`--${name} needs a value.`);
    return v;
  };
  const comparison = readJson<Comparison & { workUuid: string | null }>(
    join(compareDir, 'comparison.json'),
  );
  if (!comparison.workUuid)
    throw new Error('comparison.json names no work: run compare again.');
  const decisionsPath = path('decisions');
  const candidatesPath = path('candidates');
  const decisions = decisionsPath
    ? readJson<Record<string, Decision>>(decisionsPath)
    : {};
  const candidates =
    candidatesPath && existsSync(candidatesPath)
      ? readJson<CandidateItem[]>(candidatesPath)
      : [];
  const result = buildOps(comparison, decisions, candidates, {
    workUuid: comparison.workUuid,
    maxOps: numberFlag(flags, 'max-ops', 50) || 50,
    maxChars: numberFlag(flags, 'max-chars', 40_000),
  });
  mkdirSync(out, { recursive: true });
  // Batches of an earlier run would be read as this run's.
  for (const f of readdirSync(out))
    if (/^ops-\d+\.json$/.test(f)) rmSync(join(out, f));
  const files = result.batches.map((b, i) => {
    const name = `ops-${String(i + 1).padStart(3, '0')}.json`;
    writeFileSync(
      join(out, name),
      `${JSON.stringify({ workUuid: comparison.workUuid, rows: b.rows, ops: b.ops }, null, 2)}\n`,
    );
    return { file: name, ops: b.ops.length, estimate: b.estimate };
  });
  const plan = {
    batches: files,
    undecided: result.undecided,
    skipped: result.skipped,
    marked: result.marked,
    oversized: result.oversized.map((i) => files[i - 1].file),
  };
  writeFileSync(join(out, 'plan.json'), `${JSON.stringify(plan, null, 2)}\n`);
  io.stdout(
    `${JSON.stringify({
      batches: files.length,
      ops: files.reduce((n, f) => n + f.ops, 0),
      undecided: result.undecided.length,
      skipped: result.skipped.length,
      marked: result.marked.length,
      oversized: result.oversized.length,
    })}\n`,
  );
  return 0;
}

/** \`eft glossary import-ops\`: batched apply-work-edits ops for an approved import. */
export const importOpsCommand: Command = {
  name: 'import-ops',
  summary: 'Batched apply-work-edits ops for an approved glossary import.',
  usage: USAGE,
  run,
};
