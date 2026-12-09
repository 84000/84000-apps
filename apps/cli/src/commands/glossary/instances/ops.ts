import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  need,
  numberFlag,
  type Command,
  type Flags,
  type Io,
} from '../../../command';
import { chunkEdits, planOps } from '../../../glossary/instances/ops';
import { saveRejections } from '../../../glossary/instances/rejections';

const USAGE = `eft glossary instances ops <out-dir> [--chunk <n>]

Turns the candidates the editor confirmed into batches of apply-work-edits
ops: an add-annotation edit of kind glossary-instance for each.

<out-dir> is \`eft glossary instances find\`'s output folder, with the editor's
optional decisions.json:

  { "dropTerms": ["g-3074e30d"], "drop": ["p-77f13182:65"], "pick": { "p-944e1b2a:146": "g-9e85815c" } }

dropTerms leaves an entry out of this run, drop leaves candidates out by id,
and pick chooses the entry for an ambiguous candidate ("none" drops it). It
writes <out-dir>/ops-001.json, ops-002.json and so on, each about --chunk
edits (50), keeping a passage's edits in one file, and prints what it wrote.

It also remembers the spans of the candidates the decisions drop, whichever
entry they were proposed for, in the work's rejections file (see \`find\`), so a
later find proposes nothing that overlaps them while the text there is
unchanged. A dropTerms entry is not remembered. Running it again changes
nothing. Decisions that name a candidate or entry the run did not find are
printed as unmatched; decide those again before applying.`;

function run(args: string[], flags: Flags, io: Io): number {
  need(args, 1, 'glossary instances ops', USAGE);
  const [out] = args;
  const chunk = Math.max(1, numberFlag(flags, 'chunk', 50));
  const plan = planOps(out, new Date(io.now()));
  if (plan.added.length)
    saveRejections(plan.rejectionsFile, plan.remembered, plan.added);
  const files = chunkEdits(plan.edits, chunk).map((batch, i) => {
    const file = `ops-${String(i + 1).padStart(3, '0')}.json`;
    writeFileSync(join(out, file), JSON.stringify(batch));
    return { file, edits: batch.length };
  });
  io.stdout(
    `${JSON.stringify({
      edits: plan.edits.length,
      files,
      rejected: plan.added.length,
      remembered: plan.remembered.length + plan.added.length,
      ...(plan.unmatched.length ? { unmatched: plan.unmatched } : {}),
    })}\n`,
  );
  return 0;
}

/** `eft glossary instances ops`: apply-work-edits ops for the confirmed instances. */
export const instancesOpsCommand: Command = {
  name: 'ops',
  summary: 'Turn the confirmed candidates into apply-work-edits ops.',
  usage: USAGE,
  run,
};
