import { createHash } from 'node:crypto';
import { packBatches, type Batch, type BatchLimits } from '../batches';
import { englishKey, newAuthorityFor } from '../candidates';
import { AUTHORITY_CLASSIFICATIONS } from '@eightyfourthousand/data-access/ops';
import type { Comparison, EntryRef, RowResult } from './compare';

/**
 * An editor's decision for a row: an authority uuid, `skip`, a new authority
 * with its classification (and the headword, when not the proposed one), or
 * `new:<label>` for a row sharing the new authority an earlier row created
 * under that label.
 */
export type Decision =
  | string
  | {
      new: {
        classification: string;
        headword?: string;
        headwordLanguage?: string;
      };
      share?: string;
    };

const CLASSIFICATIONS = new Set<string>(AUTHORITY_CLASSIFICATIONS);
const NEEDS_CLASSIFICATION = `a new authority needs a classification: give { "new": { "classification": … } }, one of ${AUTHORITY_CLASSIFICATIONS.join(', ')}`;

/** The headword `eft glossary candidates` proposes for a new authority. */
export interface CandidateItem {
  id: string | number;
  newAuthority?: { headword: string | null; headwordLanguage: string };
}

export interface OpsOptions extends BatchLimits {
  workUuid: string;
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

/** A new authority rows share by label, and the row that created it. */
interface SharedAuthority {
  uuid: string;
  classification: string;
  row: number;
}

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
  shared: Map<string, SharedAuthority>,
  workUuid: string,
): { authority: unknown } | { reason: string } {
  if (typeof decision === 'string' && UUID.test(decision))
    return { authority: decision.toLowerCase() };
  const match =
    typeof decision === 'string' ? /^new(?::(.+))?$/.exec(decision) : null;
  if (typeof decision === 'string' && !match)
    return { reason: `decision "${decision}" is not a uuid, new or skip` };
  const label = typeof decision === 'string' ? match?.[1] : decision.share;
  const known = label ? shared.get(label) : undefined;
  if (typeof decision === 'string') {
    // Only a row joining a label an earlier row created needs no classification.
    if (known) return { authority: known.uuid };
    return {
      reason: label
        ? `no earlier row creates label "${label}": give its first row { "new": { "classification": … }, "share": "${label}" }`
        : NEEDS_CLASSIFICATION,
    };
  }
  const { classification } = decision.new;
  if (!classification) return { reason: NEEDS_CLASSIFICATION };
  if (!CLASSIFICATIONS.has(classification))
    return {
      reason: `classification "${classification}" is not one of ${AUTHORITY_CLASSIFICATIONS.join(', ')}`,
    };
  if (known) {
    return known.classification === classification
      ? { authority: known.uuid }
      : {
          reason: `label "${label}" is classified ${known.classification} by row ${known.row}`,
        };
  }
  // Without a headword in the decision, the one candidates proposes, or
  // without a candidates file the one it would: Sanskrit, else Wylie, else
  // English.
  const proposed =
    decision.new.headword !== undefined
      ? decision.new
      : (candidates.get(String(row.row))?.newAuthority ??
        newAuthorityFor({ id: row.row, names: row.create?.names }));
  if (!proposed?.headword)
    return { reason: 'no headword for the new authority' };
  if (!proposed.headwordLanguage)
    return { reason: 'no headword language for the new authority' };
  const created = {
    headword: proposed.headword,
    headwordLanguage: proposed.headwordLanguage,
    definition: null,
    classification,
  };
  if (!label) return { authority: { new: created } };
  const uuid = sharedAuthorityUuid(
    workUuid,
    label,
    proposed.headword,
    proposed.headwordLanguage,
  );
  shared.set(label, { uuid, classification, row: row.row });
  return { authority: { new: { ...created, uuid } } };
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
  const shared = new Map<string, SharedAuthority>();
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
      if (!row.patch.expect.authority)
        throw new Error(
          'comparison.json was written by an older eft, whose updates would not catch a relink: run compare again.',
        );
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
  const { batches, oversized } = packBatches(planned, options);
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
