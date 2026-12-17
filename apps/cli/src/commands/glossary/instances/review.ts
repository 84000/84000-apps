import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { glossaryInstanceReviewFile } from '@eightyfourthousand/data-access/ops';
import {
  need,
  textFlag,
  type Command,
  type Flags,
  type Io,
} from '../../../command';
import { buildReview } from '../../../glossary/instances/review';

const USAGE = `eft glossary instances review <snapshot-dir> <out> [--previous <file>]

Writes the glossary-instance review document for a work: a row for every
glossary instance already in the work and for every new match of every entry,
for the editor to decide. Nothing is judged, suggested or decided, and nothing
goes to the database.

<snapshot-dir> is the work's unpacked draft snapshot (84000/cache/work/<toh>/
<generated>/<toh>). New matches follow \`find\`'s rules, except that where
entries share a span each gets a row, and an entry matching the exact span of
another entry's instance gets one too; no rejections file is read. Each row is
flagged by the checks it fails: tibetan-not-found, not-aligned, shared-span,
proper-lowercase, compound, foreign, endnote and front-back.

<out> is the document's file, or a folder (any path not ending .json) to
write <toh>_glossary-instances.json in.

--previous names an earlier document whose suggestions, decisions, notes and
entry statuses carry over by row id. A decision lapses, and its row counts as
not yet decided, when the passage's text at the row's span has changed. A row
removed by decision stays, as removed, while its text is unchanged, even when
the snapshot no longer has it.

Prints the counts of rows, entries and flags, and of existing links to an
entry not in the work's glossary, which have no row. Needs no network access and no
credentials.`;

/** Where to write: `out` itself for a `.json` path, else a file inside it. */
const outFile = (out: string, toh: string) =>
  out.endsWith('.json') && !(existsSync(out) && statSync(out).isDirectory())
    ? out
    : join(out, glossaryInstanceReviewFile(toh));

function run(args: string[], flags: Flags, io: Io): number {
  need(args, 2, 'glossary instances review', USAGE);
  const [snap, out] = args;
  const { review, stats } = buildReview(snap, textFlag(flags, 'previous'));
  const file = outFile(out, review.work.toh);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(review, null, 1) + '\n');
  io.stdout(`${JSON.stringify({ file, ...stats })}\n`);
  return 0;
}

/** `eft glossary instances review`: the review document for a work. */
export const instancesReviewCommand: Command = {
  name: 'review',
  summary: "Write the review document of a work's glossary instances.",
  usage: USAGE,
  run,
};
