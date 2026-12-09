import { createHash } from 'node:crypto';
import { englishKey, newAuthorityFor } from '../candidates';
import type { Comparison, EntryRef, RowResult } from './compare';

/**
 * An editor's decision for a row: an authority uuid, `new`, `new:<label>`
 * (rows with one label share one new authority), `skip`, or a new authority
 * with the headword the editor chose.
 */
export type Decision =
  | string
  | {
      new: { headword: string; headwordLanguage: string };
      share?: string;
    };

/** The headword `eft glossary candidates` proposes for a new authority. */
export interface CandidateItem {
  id: string | number;
  newAuthority?: { headword: string | null; headwordLanguage: string };
}

export interface OpsOptions {
  workUuid: string;
  /** Most ops in one call. */
  maxOps: number;
  /** Most characters a call's dry run should come to, by estimate. */
  maxChars: number;
}

/** A batch of ops for one `apply-work-edits` call, with the rows it writes. */
export interface Batch {
  ops: unknown[];
  rows: number[];
  /** Estimated characters of the dry run's result. */
  estimate: number;
}

export interface OpsResult {
  batches: Batch[];
  /** New rows with no decision, or a decision that can't be used: not written. */
  undecided: { row: number; reason: string }[];
  skipped: number[];
  /** Entries the import writes or matches whose matching mode is `marked`. */
  marked: EntryRef[];
  /** Batches whose one op alone is estimated past `maxChars`. */
  oversized: number[];
}

/**
 * A dry run reports each entry before and after, with the names rows it
 * touches. Measured on the local stack, a call's result came to at most
 * about this overhead, plus a fixed amount per op and a multiple of the
 * ops' own characters; the estimate errs high.
 */
export const RESULT_PER_CALL = 2_600;
export const RESULT_PER_OP = 1_200;
export const RESULT_PER_OP_CHAR = 3;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A stable uuid for a new authority several entries share. The headword is
 * part of it, so a label reused in a later import for another term makes
 * another authority rather than joining the first.
 */
export function sharedAuthorityUuid(
  workUuid: string,
  label: string,
  headword: string,
  headwordLanguage: string,
): string {
  const h = createHash('sha1')
    .update(
      ['glossary-import', workUuid, label, headwordLanguage, headword].join(
        '\u0001',
      ),
    )
    .digest('hex');
  const variant = ((parseInt(h[16], 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

function authorityFor(
  row: RowResult,
  decision: Decision,
  candidates: Map<string, CandidateItem>,
  shared: Map<string, string>,
  workUuid: string,
): { authority: unknown } | { reason: string } {
  if (typeof decision === 'string' && UUID.test(decision))
    return { authority: decision.toLowerCase() };
  const match =
    typeof decision === 'string' ? /^new(?::(.+))?$/.exec(decision) : null;
  if (typeof decision === 'string' && !match)
    return { reason: `decision "${decision}" is not a uuid, new or skip` };
  // Without a candidates file, the headword is the one candidates would
  // propose: Sanskrit, else Wylie, else English.
  const proposed =
    typeof decision === 'string'
      ? (candidates.get(String(row.row))?.newAuthority ??
        newAuthorityFor({ id: row.row, names: row.create?.names }))
      : decision.new;
  if (!proposed?.headword || !proposed.headwordLanguage)
    return { reason: 'no headword for the new authority' };
  const label = typeof decision === 'string' ? match?.[1] : decision.share;
  if (!label)
    return {
      authority: {
        new: {
          headword: proposed.headword,
          headwordLanguage: proposed.headwordLanguage,
          definition: null,
        },
      },
    };
  const known = shared.get(label);
  if (known) return { authority: known };
  const uuid = sharedAuthorityUuid(
    workUuid,
    label,
    proposed.headword,
    proposed.headwordLanguage,
  );
  shared.set(label, uuid);
  return {
    authority: {
      new: {
        headword: proposed.headword,
        headwordLanguage: proposed.headwordLanguage,
        definition: null,
        uuid,
      },
    },
  };
}

/**
 * The `apply-work-edits` ops an approved import writes, in batches: an
 * `upsert-glossary-entry` per new row with its decided authority, and a
 * `patch-glossary-entry` per update that sets only what differs. A batch
 * closes at `maxOps` ops or when its dry run would pass `maxChars`. Rows
 * the editor skipped, and new rows without a usable decision, are left out.
 */
export function buildOps(
  comparison: Comparison,
  decisions: Record<string, Decision>,
  candidateItems: readonly CandidateItem[],
  options: OpsOptions,
): OpsResult {
  const candidates = new Map(candidateItems.map((c) => [String(c.id), c]));
  const shared = new Map<string, string>();
  const entryKeys = new Map<string, number>();
  const undecided: OpsResult['undecided'] = [];
  const skipped: number[] = [];
  const planned: { row: number; op: unknown }[] = [];
  for (const row of comparison.rows) {
    const decision = decisions[String(row.row)];
    if (
      decision === 'skip' &&
      (row.status === 'new' || row.status === 'update')
    ) {
      skipped.push(row.row);
      continue;
    }
    if (row.status === 'update' && row.patch) {
      planned.push({
        row: row.row,
        op: { op: 'patch-glossary-entry', ...row.patch },
      });
    } else if (row.status === 'new' && row.create) {
      if (!decision) {
        undecided.push({ row: row.row, reason: 'no decision' });
        continue;
      }
      const chosen = authorityFor(
        row,
        decision,
        candidates,
        shared,
        options.workUuid,
      );
      if ('reason' in chosen) {
        undecided.push({ row: row.row, reason: chosen.reason });
        continue;
      }
      // apply-work-edits derives a new entry's uuid from its authority (a
      // new one by its headword) and main English, so two such rows would
      // write one entry.
      const authority = chosen.authority as
        | string
        | {
            new: { uuid?: string; headword: string; headwordLanguage: string };
          };
      const authorityKey =
        typeof authority === 'string'
          ? authority
          : (authority.new.uuid ??
            `new:${authority.new.headwordLanguage}:${authority.new.headword}`);
      const root = row.create.names[0];
      if (root?.language === 'en') {
        const key = `${authorityKey}\u0001${englishKey(root.content)}`;
        const first = entryKeys.get(key);
        if (first !== undefined) {
          undecided.push({
            row: row.row,
            reason: `row ${first} gives the same English for the same authority, and both would write one entry`,
          });
          continue;
        }
        entryKeys.set(key, row.row);
      }
      planned.push({
        row: row.row,
        op: {
          op: 'upsert-glossary-entry',
          entry: { authority: chosen.authority, ...row.create },
        },
      });
    }
  }
  // A shared new authority is created by its first op, so later ops naming
  // it go in the same batch or after; keeping input order ensures that.
  const batches: Batch[] = [];
  let current: Batch = { ops: [], rows: [], estimate: RESULT_PER_CALL };
  for (const { row, op } of planned) {
    const size = RESULT_PER_OP + JSON.stringify(op).length * RESULT_PER_OP_CHAR;
    if (
      current.ops.length > 0 &&
      (current.ops.length >= options.maxOps ||
        current.estimate + size > options.maxChars)
    ) {
      batches.push(current);
      current = { ops: [], rows: [], estimate: RESULT_PER_CALL };
    }
    current.ops.push(op);
    current.rows.push(row);
    current.estimate += size;
  }
  if (current.ops.length) batches.push(current);
  const oversized = batches.flatMap((b, i) =>
    b.estimate > options.maxChars ? [i + 1] : [],
  );
  const written = new Set(batches.flatMap((b) => b.rows));
  const marked = comparison.rows
    .filter(
      (r) =>
        r.entry?.glossMode === 'marked' &&
        (written.has(r.row) || r.status === 'unchanged'),
    )
    .map((r) => r.entry as EntryRef);
  return { batches, undecided, skipped, marked, oversized };
}
