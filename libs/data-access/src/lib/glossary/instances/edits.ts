import type { AddAnnotationEdit } from '../../passage/edit-types';
import type { GlossaryInstanceCandidate, GlossaryInstanceTerm } from './find';

/** What an editor decided about a run's candidates. */
export interface GlossaryInstanceDecisions {
  /** Entries left out of this run, by anchor. */
  dropTerms?: string[];
  /** Candidates left out, by id. */
  drop?: string[];
  /** The entry for a candidate, by id; "none" drops it. */
  pick?: Record<string, string>;
}

/** An `add-annotation` edit adding one glossary instance. */
export type GlossaryInstanceEdit = AddAnnotationEdit & {
  kind: 'glossary-instance';
  end: number;
  text: string;
  data: { glossary: string };
};

/**
 * The edits that add the candidates the decisions keep. `unknown` names the
 * candidates whose entry is not among `terms`; they get no edit.
 */
export function buildInstanceEdits(
  candidates: GlossaryInstanceCandidate[],
  terms: GlossaryInstanceTerm[],
  decisions: GlossaryInstanceDecisions = {},
): { edits: GlossaryInstanceEdit[]; unknown: { id: string; term: string }[] } {
  const byAnchor = new Map(terms.map((t) => [t.anchor, t]));
  const dropTerms = new Set(decisions.dropTerms ?? []);
  const drop = new Set(decisions.drop ?? []);
  const pick = decisions.pick ?? {};
  const edits: GlossaryInstanceEdit[] = [];
  const unknown: { id: string; term: string }[] = [];
  for (const c of candidates) {
    const anchor = pick[c.id] ?? c.term;
    if (drop.has(c.id) || dropTerms.has(anchor) || anchor === 'none') continue;
    const t = byAnchor.get(anchor);
    if (!t) {
      unknown.push({ id: c.id, term: anchor });
      continue;
    }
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
  return { edits, unknown };
}

/**
 * Split edits into batches of about `chunk`, keeping a passage's edits
 * together: each `apply-work-edits` call is all-or-nothing.
 */
export function chunkEdits<T extends { passageUuid: string }>(
  edits: T[],
  chunk: number,
): T[][] {
  const batches: T[][] = [];
  let batch: T[] = [];
  for (const e of edits) {
    if (
      batch.length >= chunk &&
      batch[batch.length - 1].passageUuid !== e.passageUuid
    ) {
      batches.push(batch);
      batch = [];
    }
    batch.push(e);
  }
  if (batch.length) batches.push(batch);
  return batches;
}
