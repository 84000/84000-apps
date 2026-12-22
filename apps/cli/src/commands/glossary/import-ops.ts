import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  need,
  numberFlag,
  type Command,
  type Flags,
  type Io,
} from '../../command';
import { writeBatchFiles } from '../../glossary/batches';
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
that differ and expecting the entry's authority and their stored values, so
apply-work-edits refuses it if the entry has changed or been relinked since.

<compare-dir> is \`eft glossary compare\`'s output. --decisions is a JSON
object by row number: an authority uuid, "skip", { "new": { "classification",
"headword"?, "headwordLanguage"? }, "share"?: "<label>" } for a new authority,
or "new:<label>" for a row sharing the new authority an earlier row created
under that label. classification is term, person, place, thing or text.
"skip" leaves out an update as well. New rows need a decision; one without is
not written. A new authority without a headword takes the newAuthority
headword from --candidates (\`eft glossary candidates\`' candidates.json);
without it, the headword is proposed the same way, from the row's Sanskrit,
else its Wylie, else its English.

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
  const names = writeBatchFiles(
    out,
    result.batches.map((b) => ({
      workUuid: comparison.workUuid,
      rows: b.rows,
      ops: b.ops,
    })),
  );
  const files = result.batches.map((b, i) => ({
    file: names[i],
    ops: b.ops.length,
    estimate: b.estimate,
  }));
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
