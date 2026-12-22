/**
 * An editor's decisions on `eft glossary check` findings, as
 * `patch-glossary-entry` ops that expect what the snapshot stored: the entry's
 * authority and the values they change.
 */

import { GLOSSARY_DEFINITION_RENDS } from '@eightyfourthousand/data-access/ops';
import { authorityFault, type StoredEntry } from '../import/entry-diff';

/** One decision in decisions.json. */
export interface Decision {
  uuid: string;
  action: 'apply' | 'skip';
  definition?: string;
  definitionRend?: string | null;
}

export interface PatchOp {
  op: 'patch-glossary-entry';
  uuid: string;
  set: { definition?: string; definitionRend?: string | null };
  expect: {
    authority: string;
    definition?: string | null;
    definitionRend?: string | null;
  };
}

const RENDS: readonly unknown[] = GLOSSARY_DEFINITION_RENDS;

const has = (o: object, key: string) =>
  Object.prototype.hasOwnProperty.call(o, key);

/** Why a decision can't be used, or null when it can. */
function problem(
  d: Record<string, unknown>,
  entries: ReadonlyMap<string, StoredEntry>,
  seen: Set<string>,
): string | null {
  const uuid = String(d.uuid).toLowerCase();
  if (seen.has(uuid)) return 'has more than one decision';
  seen.add(uuid);
  if (!entries.has(uuid)) return 'is not an entry in the snapshot';
  if (d.action !== 'apply' && d.action !== 'skip')
    return `has action ${JSON.stringify(d.action)}: give apply or skip`;
  if (d.action === 'skip') return null;
  const entry = entries.get(uuid) as StoredEntry;
  const fault = authorityFault(entry);
  if (fault === 'missing')
    return 'has no authority in the snapshot, so a relink could not be refused: download it again';
  // check chose its finding by `authority`, which a snapshot reads apart from
  // the entry: an op expecting the entry's would let a relink in between pass.
  if (fault === 'relinked')
    return 'was relinked while the snapshot was taken, so its finding is for the old authority: skip it, and check a new download';
  if (!has(d, 'definition') && !has(d, 'definitionRend'))
    return 'is an apply with neither definition nor definitionRend';
  if (has(d, 'definition') && typeof d.definition !== 'string')
    return 'has a definition that is not a string';
  if (
    has(d, 'definitionRend') &&
    d.definitionRend !== null &&
    !RENDS.includes(d.definitionRend)
  )
    return `has definitionRend ${JSON.stringify(d.definitionRend)}: give null or one of ${GLOSSARY_DEFINITION_RENDS.join(', ')}`;
  const stored = entry.definitionRend ?? null;
  // apply-work-edits takes only allowed values in expect, so it would refuse
  // the op's whole batch.
  if (has(d, 'definitionRend') && stored !== null && !RENDS.includes(stored))
    return `stores definitionRend ${JSON.stringify(stored)}, which apply-work-edits can't expect: change it in the editor`;
  return null;
}

/**
 * Each `apply` decision as one op setting only the fields it gives and
 * expecting the entry's authority and the stored value of each. Throws, naming
 * every entry, when a decision is malformed, names an entry the snapshot lacks,
 * applies to one with no authority or two that disagree, gives an apply nothing
 * to set or a rend outside the allowed values, or repeats an entry.
 */
export function decisionOps(
  decisions: unknown,
  stored: readonly StoredEntry[],
): { ops: PatchOp[]; skipped: string[] } {
  if (!Array.isArray(decisions))
    throw new Error('The decisions file must hold a JSON array.');
  const entries = new Map(stored.map((e) => [e.uuid.toLowerCase(), e]));
  const seen = new Set<string>();
  const problems: string[] = [];
  decisions.forEach((d, i) => {
    if (!d || typeof d !== 'object' || typeof d.uuid !== 'string') {
      problems.push(`Decision ${i + 1} names no entry uuid.`);
      return;
    }
    const why = problem(d, entries, seen);
    if (why) problems.push(`${d.uuid} ${why}.`);
  });
  if (problems.length)
    throw new Error(
      `No operations written; fix the decisions file:\n${problems.join('\n')}`,
    );
  const ops: PatchOp[] = [];
  const skipped: string[] = [];
  for (const d of decisions as Decision[]) {
    const entry = entries.get(d.uuid.toLowerCase()) as StoredEntry;
    if (d.action === 'skip') {
      skipped.push(entry.uuid);
      continue;
    }
    const op: PatchOp = {
      op: 'patch-glossary-entry',
      uuid: entry.uuid,
      set: {},
      expect: { authority: entry.authorityUuid },
    };
    if (has(d, 'definition')) {
      op.set.definition = d.definition;
      op.expect.definition = entry.definition ?? null;
    }
    if (has(d, 'definitionRend')) {
      op.set.definitionRend = d.definitionRend ?? null;
      op.expect.definitionRend = entry.definitionRend ?? null;
    }
    ops.push(op);
  }
  return { ops, skipped };
}
