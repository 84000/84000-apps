import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Candidate, Summary, Term } from './find';
import { readJsonl } from './files';
import { holds, readRejections, type Rejection } from './rejections';

/** What the editor decided about the candidates, as `decisions.json` holds it. */
export interface Decisions {
  /** Entries left out of this run (not remembered). */
  dropTerms?: string[];
  /** Candidates left out, by id (remembered). */
  drop?: string[];
  /** The entry for a candidate, by id; "none" drops it (remembered). */
  pick?: Record<string, string>;
}

/** An `add-annotation` edit for `apply-work-edits`. */
export interface AddInstance {
  op: 'add-annotation';
  passageUuid: string;
  kind: 'glossary-instance';
  start: number;
  end: number;
  text: string;
  data: { glossary: string };
}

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

  const edits: AddInstance[] = [];
  for (const c of candidates) {
    const anchor = pick[c.id] ?? c.term;
    if (drop.has(c.id) || dropTerms.has(anchor) || anchor === 'none') continue;
    const t = terms.get(anchor);
    if (!t) throw new Error(`Candidate ${c.id}: unknown term ${anchor}`);
    edits.push({
      op: 'add-annotation',
      passageUuid: c.passage,
      kind: 'glossary-instance',
      start: c.start,
      end: c.end,
      text: c.text,
      data: { glossary: t.uuid },
    });
  }
  return {
    edits,
    added,
    remembered,
    rejectionsFile: rejections.file,
    unmatched,
  };
}

/** Split edits into files of about `chunk`, keeping a passage's edits together. */
export function chunkEdits(
  edits: AddInstance[],
  chunk: number,
): AddInstance[][] {
  const files: AddInstance[][] = [];
  let batch: AddInstance[] = [];
  for (const e of edits) {
    // Each apply-work-edits call is all-or-nothing.
    if (
      batch.length >= chunk &&
      batch[batch.length - 1].passageUuid !== e.passageUuid
    ) {
      files.push(batch);
      batch = [];
    }
    batch.push(e);
  }
  if (batch.length) files.push(batch);
  return files;
}
