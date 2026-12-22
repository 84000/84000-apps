import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  need,
  numberFlag,
  type Command,
  type Flags,
  type Io,
} from '../../command';
import {
  clearBatchFiles,
  packBatches,
  writeBatchFiles,
} from '../../glossary/batches';
import { decisionOps } from '../../glossary/check/decisions';
import type { StoredEntry } from '../../glossary/import/entry-diff';
import { readDraftSnapshot } from '../../glossary/snapshot';

const USAGE = `eft glossary ops <run-dir> <decisions.json> <out-dir> [--max-ops <n>] [--max-chars <n>]

Turns an editor's decisions on \`eft glossary check\` findings into batches of
apply-work-edits ops, offline.

<run-dir> is check's out-dir: its run.json names the snapshot the entries are
read from, and the command refuses if the snapshot's glossary changed since
the check. <decisions.json> is a JSON array of
{ "uuid": "<entry uuid>", "action": "apply" | "skip", "definition"?: string,
"definitionRend"?: string | null }. Each apply becomes a patch-glossary-entry
that sets only the fields it gives and expects what the snapshot stored: the
entry's authority and the value of each field it sets. So apply-work-edits
refuses it if the entry has changed or been relinked since. A decision for an
entry not in the snapshot, an apply with nothing to set, or for an entry with no
authority or one relinked while the snapshot was taken, a definitionRend outside
the allowed values, or two decisions for one entry fail the command, and nothing
is written.

A batch closes at --max-ops ops (50) or when its dry run would come to more
than --max-chars characters (40000) by estimate. Writes <out-dir>/ops-001.json
and so on, each { workUuid, ops }, and prints their paths; with every
decision a skip, writes none and says so.`;

/** The length of an entry as a dry run reports it: its stored fields, not the reader's. */
const reported = (entry?: StoredEntry) => {
  if (!entry) return 0;
  const { uuid, authorityUuid, definition, definitionRend, glossMode, names } =
    entry;
  return JSON.stringify({
    uuid,
    authorityUuid,
    definition,
    definitionRend,
    glossMode,
    names,
  }).length;
};

const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8'));

function run(args: string[], flags: Flags, io: Io): number {
  need(args, 3, 'glossary ops', USAGE);
  const [runDir, decisionsPath, out] = args;
  const runPath = join(runDir, 'run.json');
  const runInfo = readJson<{ snapshot?: string; glossaryHash?: string }>(
    runPath,
  );
  if (!runInfo.snapshot || !runInfo.glossaryHash)
    throw new Error(
      `${runPath} names no snapshot or glossary hash: run eft glossary check again.`,
    );
  const snapshot = readDraftSnapshot(runInfo.snapshot, 'ops');
  // The decisions were made on the findings of the snapshot check read; a
  // newer one unpacked in its place would put its values in expect.
  if (snapshot.glossaryHash !== runInfo.glossaryHash)
    throw new Error(
      `The snapshot changed since the check: ${join(runInfo.snapshot, 'raw', 'glossary.jsonl')} is not the file eft glossary check read. Run the check again and review its findings. No operations written.`,
    );
  const { ops, skipped } = decisionOps(
    readJson<unknown>(decisionsPath),
    snapshot.entries,
  );
  if (!ops.length) {
    // An earlier run's batches would be read as this one's.
    clearBatchFiles(out);
    io.stdout(
      `${JSON.stringify({ batches: [], ops: 0, skipped: skipped.length, note: 'Every decision is a skip: no operations file written.' })}\n`,
    );
    return 0;
  }
  const stored = new Map(snapshot.entries.map((e) => [e.uuid, e]));
  const { batches, oversized } = packBatches(
    // The dry run reports the whole entry before and after, however little
    // the op sets.
    ops.map((op) => ({
      row: op.uuid,
      op,
      chars: JSON.stringify(op).length + 2 * reported(stored.get(op.uuid)),
    })),
    {
      maxOps: numberFlag(flags, 'max-ops', 50) || 50,
      maxChars: numberFlag(flags, 'max-chars', 40_000),
    },
  );
  const files = writeBatchFiles(
    out,
    batches.map((b) => ({ workUuid: snapshot.workUuid, ops: b.ops })),
  ).map((name) => resolve(out, name));
  io.stdout(
    `${JSON.stringify({
      batches: files,
      ops: ops.length,
      skipped: skipped.length,
      oversized: oversized.map((i) => files[i - 1]),
    })}\n`,
  );
  return 0;
}

/** `eft glossary ops`: apply-work-edits ops for approved check decisions. */
export const opsCommand: Command = {
  name: 'ops',
  summary: "Batched apply-work-edits ops for a check's approved fixes.",
  usage: USAGE,
  run,
};
