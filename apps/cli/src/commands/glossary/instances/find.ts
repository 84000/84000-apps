import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  need,
  numberFlag,
  type Command,
  type Flags,
  type Io,
} from '../../../command';
import { findInstances } from '../../../glossary/instances/find';

const USAGE = `eft glossary instances find <snapshot-dir> <out-dir> [--many <n>] [--term <anchor>] [--rejections <file>]

Finds every use of a work's glossary terms in its text that is not yet a
glossary instance, as candidates for the editor to confirm.

<snapshot-dir> is the work's unpacked draft snapshot (the folder holding
raw/passages.jsonl, raw/glossary.jsonl, anchors.tsv and annotations/). Matching
is case-insensitive on whole words, over each entry's English name and its
alternatives, allowing soft hyphens and an s or es plural; where matches
overlap, the longest wins. It skips an entry whose glossMode is marked (any
other value counts as match), spans that already carry a glossary instance,
text inside a cited title or a mantra, header, acknowledgment and abbreviation
passages, the title line, and any span the editor rejected in an earlier run.

--many is the count above which a term is flagged many-hits (150). --term runs
on the entry with that g- anchor only; it finds what a whole-work run would
for that entry. --rejections names the remembered rejections file; without it
that is glossary-rejections.json in the work's folder, two levels above
<snapshot-dir> (84000/cache/work/<toh>/). Nothing goes to the database.

Writes <out-dir>/candidates.jsonl, one proposed instance per line, and
<out-dir>/summary.json, and prints the summary without its per-term counts.
Needs no network access and no credentials.`;

/** A flag's text value; refuses a missing or empty one, or the next flag read as its value. */
function textFlag(flags: Flags, name: string): string | undefined {
  const value = flags.get(name);
  if (value === undefined) return undefined;
  if (value === true || value === '' || value.startsWith('--'))
    throw new Error(`--${name} needs a value.`);
  return value;
}

function run(args: string[], flags: Flags, io: Io): number {
  need(args, 2, 'glossary instances find', USAGE);
  const [snap, out] = args;
  const { candidates, summary } = findInstances(snap, {
    many: numberFlag(flags, 'many', 150),
    only: textFlag(flags, 'term'),
    rejections: textFlag(flags, 'rejections'),
  });
  mkdirSync(out, { recursive: true });
  writeFileSync(
    join(out, 'candidates.jsonl'),
    candidates.map((c) => JSON.stringify(c)).join('\n') + '\n',
  );
  writeFileSync(join(out, 'summary.json'), JSON.stringify(summary, null, 1));
  const { byTerm, ...head } = summary;
  if (!summary.glossMode.available)
    io.stderr(
      'warning: raw/glossary.jsonl has no glossMode, so marked entries were not skipped\n',
    );
  io.stdout(`${JSON.stringify({ ...head, termsFound: byTerm.length })}\n`);
  return 0;
}

/** `eft glossary instances find`: candidate glossary instances in a work. */
export const instancesFindCommand: Command = {
  name: 'find',
  summary: "Find the uses of a work's glossary terms in its text.",
  usage: USAGE,
  run,
};
