import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  buildInstanceEdits,
  holds,
  type GlossaryInstanceDecisions,
  type GlossaryInstanceEdit,
} from '@eightyfourthousand/data-access/ops';
import type { Candidate, Summary, Term } from './find';
import { readJsonl } from './files';
import { readRejections, type Rejection } from './rejections';

export { chunkEdits } from '@eightyfourthousand/data-access/ops';

/**
 * What the editor decided about the candidates, as `decisions.json` holds it:
 * dropped entries are not remembered; dropped and "none" candidates are.
 */
export type Decisions = GlossaryInstanceDecisions;

/** An `add-annotation` edit for `apply-work-edits`. */
export type AddInstance = GlossaryInstanceEdit;

export interface OpsPlan {
  edits: AddInstance[];
  /** Spans the decisions drop that are not yet remembered. */
  added: Rejection[];
  /** The rejections already remembered. */
  remembered: Rejection[];
  /** Where the work's rejections are kept. */
  rejectionsFile: string;
  /** Decisions that name a candidate or entry this run did not find. */
  unmatched: string[];
}

/** Read a run's `find` output; names the missing file when there is none. */
export function readRun(out: string) {
  if (!existsSync(out)) throw new Error(`Run folder not found: ${out}`);
  for (const name of ['candidates.jsonl', 'summary.json']) {
    if (!existsSync(join(out, name)))
      throw new Error(
        `${join(out, name)} not found: run \`eft glossary instances find\` first`,
      );
  }
  return {
    candidates: readJsonl<Candidate>(join(out, 'candidates.jsonl')),
    summary: JSON.parse(
      readFileSync(join(out, 'summary.json'), 'utf8'),
    ) as Summary,
  };
}

/**
 * The edits the decisions leave, and the spans they reject. Nothing is written:
 * the caller saves the rejections and the edits.
 */
export function planOps(out: string, now: Date): OpsPlan {
  const { candidates, summary } = readRun(out);
  const { snapshot, rejections } = summary;
  if (!rejections)
    throw new Error(`${out} predates remembered rejections: run find again`);
  const terms = new Map(
    readJsonl<Term>(join(snapshot, 'raw/glossary.jsonl')).map((t) => [
      t.anchor,
      t,
    ]),
  );
  const path = join(out, 'decisions.json');
  const d: Decisions = existsSync(path)
    ? JSON.parse(readFileSync(path, 'utf8'))
    : {};
  const dropTerms = new Set(d.dropTerms ?? []);
  const drop = new Set(d.drop ?? []);
  const pick = d.pick ?? {};
  const passages = new Map(
    readJsonl<{ uuid: string; anchor: string; content: string }>(
      join(snapshot, 'raw/passages.jsonl'),
    ).map((p) => [p.uuid, p]),
  );
  const remembered = readRejections(rejections.file);
  // Decisions for candidates this run did not find no longer apply. A drop the
  // run did not find because it is already remembered still does; choosing a
  // term for one does not.
  const found = new Set(candidates.map((c) => c.id));
  const ids = new Set([
    ...found,
    ...remembered
      .filter((r) => holds(r, passages.get(r.passage)?.content))
      .map((r) => r.id),
  ]);
  const unmatched = [
    ...[...drop].filter((id) => !ids.has(id)),
    ...Object.keys(pick).filter(
      // Choosing a term needs the candidate itself.
      (id) => !(pick[id] === 'none' ? ids : found).has(id),
    ),
    ...[...dropTerms].filter((t) => !terms.has(t)),
  ];
  // The editor confirmed these drops: remember each span, for any entry.
  const byId = new Map(candidates.map((c) => [c.id, c]));
  const dropped = [
    ...new Set([
      ...drop,
      ...Object.keys(pick).filter((id) => pick[id] === 'none'),
    ]),
  ]
    .map((id) => byId.get(id))
    .filter((c): c is Candidate => c !== undefined);
  const key = (r: Pick<Rejection, 'passage' | 'start' | 'end' | 'text'>) =>
    `${r.passage}:${r.start}:${r.end}:${r.text}`;
  const known = new Set(remembered.map(key));
  const added = dropped
    .map((c) => ({
      id: c.id,
      passage: c.passage,
      anchor: passages.get(c.passage)?.anchor,
      start: c.start,
      end: c.end,
      text: c.text,
      rejectedAt: now.toISOString(),
    }))
    .filter((r) => !known.has(key(r)));

  const built = buildInstanceEdits(candidates, [...terms.values()], d);
  const [missing] = built.unknown;
  if (missing)
    throw new Error(`Candidate ${missing.id}: unknown term ${missing.term}`);
  return {
    edits: built.edits,
    added,
    remembered,
    rejectionsFile: rejections.file,
    unmatched,
  };
}
