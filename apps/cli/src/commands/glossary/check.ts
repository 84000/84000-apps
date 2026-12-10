import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { need, type Command, type Flags, type Io } from '../../command';
import { loadLibrary } from '../../glossary/candidates';
import { readContexts } from '../../glossary/check/contexts';
import {
  definitionCandidates,
  entryFindings,
} from '../../glossary/check/findings';
import { readDraftSnapshot } from '../../glossary/snapshot';

const USAGE = `eft glossary check <snapshot-dir> <out-dir> [--library <dir>]

Finds a work's glossary problems in its draft snapshot, offline:
- empty-definition: an entry set to combine its definition with its
  authority's (override, append or prepend) that the reader shows with no
  definition. It gives the entry's own stored definition when it has text the
  reader hides (ownDefinition, and ownDefinitionText as plain text), its
  first 3 instances in this work with the text around them (contexts), and,
  with --library, every definition other works show for its authority, the
  most widely shown first, with the Tohs that show it (candidates).
- invalid-value: a definitionRend or glossMode outside the allowed values.

<snapshot-dir> is the work's unpacked draft snapshot (the folder holding
manifest.json and raw/glossary.jsonl), in format 3 or later; contexts also
read annotations/glossary-instances.tsv and raw/passages.jsonl. --library is
an unpacked glossary.library layer (entries.tsv and authorities.tsv).

Writes <out-dir>/findings.jsonl, one finding per line, and <out-dir>/run.json,
which \`eft glossary ops\` reads to find the snapshot again (with a hash of its
glossary, so ops refuses a snapshot that changed since), and prints a summary
with the out-dir.`;

function run(args: string[], flags: Flags, io: Io): number {
  need(args, 2, 'glossary check', USAGE);
  const [tree, out] = args;
  const libraryDir = flags.get('library');
  if (libraryDir === true || libraryDir === '')
    throw new Error('--library needs a value.');
  const snapshot = readDraftSnapshot(tree, 'check');
  const library = libraryDir
    ? loadLibrary(libraryDir, snapshot.workUuid)
    : null;
  const contexts = readContexts(tree);
  const findings = snapshot.entries.flatMap((entry) =>
    entryFindings(
      entry,
      (authority) =>
        library
          ? definitionCandidates(library, authority, snapshot.tohs)
          : null,
      contexts.of,
    ),
  );
  const notes = [
    ...(library ? [] : ['Candidates skipped: no --library given.']),
    ...(contexts.instances
      ? []
      : [
          'The snapshot has no annotations/glossary-instances.tsv: contexts are empty.',
        ]),
    ...(contexts.instances && !contexts.passages
      ? [
          'The snapshot has no raw/passages.jsonl: contexts give only the instance text.',
        ]
      : []),
  ];
  mkdirSync(out, { recursive: true });
  writeFileSync(
    join(out, 'findings.jsonl'),
    findings.map((f) => `${JSON.stringify(f)}\n`).join(''),
  );
  writeFileSync(
    join(out, 'run.json'),
    `${JSON.stringify(
      {
        snapshot: resolve(tree),
        workUuid: snapshot.workUuid,
        toh: snapshot.tohs[0] ?? null,
        tohs: snapshot.tohs,
        formatVersion: snapshot.formatVersion,
        glossaryHash: snapshot.glossaryHash,
        candidatesIncluded: Boolean(library),
        library: libraryDir ? resolve(libraryDir) : null,
        notes,
      },
      null,
      2,
    )}\n`,
  );
  const count = (kind: string) =>
    findings.filter((f) => f.kind === kind).length;
  io.stdout(
    `${JSON.stringify({
      out,
      entries: snapshot.entries.length,
      emptyDefinition: count('empty-definition'),
      invalidValue: count('invalid-value'),
      candidatesIncluded: Boolean(library),
      ...(notes.length ? { notes } : {}),
    })}\n`,
  );
  return 0;
}

/** `eft glossary check`: a work's glossary problems, from its draft snapshot. */
export const checkCommand: Command = {
  name: 'check',
  summary: "Find a work's empty reader definitions and invalid values.",
  usage: USAGE,
  run,
};
