import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import {
  buildGlossaryInstanceReviewOps,
  chunkGlossaryInstanceReviewOps,
  type GlossaryInstanceReview,
} from '@eightyfourthousand/data-access/ops';
import {
  need,
  numberFlag,
  type Command,
  type Flags,
  type Io,
} from '../../../command';

const USAGE = `eft glossary instances review-ops <document> <out-dir> [--chunk <n>]

Turns the editor's decisions in a glossary-instance review document (see
\`review\`) into batches of apply-work-edits ops. Only decided rows give
edits:

  keep    a new match is added; an existing instance stays as it is
  remove  an existing instance is removed; a new match stays unlinked
  move    the instance, if any, is removed and the target entry added

An undecided row, a lapsed decision or a suggestion gives nothing, so the
draft stays as it is there. Keeping one row of a shared span decides only that
row.

It writes <out-dir>/ops-001.json, ops-002.json and so on, each at most --chunk
edits (50, also the most it takes), keeping a passage's edits in one file:
only a passage with more edits than that gets a larger file, of its own. It
first removes the ops files an earlier run left there. With nothing to write it writes no files.
Prints the counts of edits, additions, removals and decided rows, and the
files written. Needs no network access and no credentials.`;

const OPS_FILE = /^ops-\d{3,}\.json$/;

/** The most edits a file holds, a passage's own aside. */
const MAX_CHUNK = 50;

function run(args: string[], flags: Flags, io: Io): number {
  need(args, 2, 'glossary instances review-ops', USAGE);
  const [document, out] = args;
  const chunk = Math.min(
    MAX_CHUNK,
    Math.max(1, numberFlag(flags, 'chunk', MAX_CHUNK)),
  );
  if (!existsSync(document))
    throw new Error(`Review document not found: ${document}`);
  const review = JSON.parse(
    readFileSync(document, 'utf8'),
  ) as GlossaryInstanceReview;
  const ops = buildGlossaryInstanceReviewOps(review);

  mkdirSync(out, { recursive: true });
  const cleared = readdirSync(out).filter((name) => OPS_FILE.test(name));
  for (const name of cleared) rmSync(join(out, name));
  const files = chunkGlossaryInstanceReviewOps(ops, chunk).map((batch, i) => {
    const file = `ops-${String(i + 1).padStart(3, '0')}.json`;
    writeFileSync(join(out, file), JSON.stringify(batch));
    return { file, edits: batch.length };
  });
  io.stdout(
    `${JSON.stringify({
      edits: ops.edits.length,
      adds: ops.adds,
      removes: ops.removes,
      decided: ops.decided,
      undecided: ops.undecided,
      files,
      ...(cleared.length ? { cleared: cleared.length } : {}),
    })}\n`,
  );
  return 0;
}

/** `eft glossary instances review-ops`: apply-work-edits ops for a review's decisions. */
export const instancesReviewOpsCommand: Command = {
  name: 'review-ops',
  summary: "Turn a review document's decisions into apply-work-edits ops.",
  usage: USAGE,
  run,
};
