import { toEwtsWithWarnings } from '@eightyfourthousand/lib-tibetan';
import { englishKey } from '../candidates';
import {
  authorityFault,
  diffEntry,
  newEntry,
  tibetanKeys,
  wylieKey,
  type EntryDiff,
  type OpName,
  type StoredEntry,
} from './entry-diff';
import type { ParsedRow } from './row';

export type RowStatus = 'new' | 'update' | 'unchanged' | 'flagged';

/** An entry as the report names it. */
export interface EntryRef {
  uuid: string;
  anchor: string | null;
  english: string | null;
  wylie: string[];
  glossMode: string;
}

/** One row's place in the import. */
export interface RowResult {
  row: number;
  english: string | null;
  wylie: string[];
  status: RowStatus;
  /** For a flagged row: why it is not written. */
  reasons: string[];
  warnings: string[];
  /** The row's definition is not written: the matched entry shows its authority's. */
  authorityDefinition?: boolean;
  /** The entry an update or unchanged row matched. */
  entry?: EntryRef;
  /** The entries an ambiguous row matched. */
  matches?: EntryRef[];
  /** For an update: one line per change. */
  changes?: string[];
  /** For an update: the `patch-glossary-entry` it needs. */
  patch?: { uuid: string; set: EntryDiff['set']; expect: EntryDiff['expect'] };
  /** For a new row: the `upsert-glossary-entry` entry, without its authority. */
  create?: { names: OpName[]; definition?: string; definitionRend: string };
}

export interface Comparison {
  rows: RowResult[];
  /** Entries of the glossary no row matched. They are reported, never deleted. */
  missing: EntryRef[];
  summary: {
    rows: number;
    flagged: number;
    new: number;
    update: number;
    unchanged: number;
    missing: number;
  };
}

/** Why an update of an entry is not written, by its `authorityFault`. */
const UNGUARDED = {
  missing:
    'the entry has no authority in the snapshot, so a relink could not be refused: download it again',
  relinked:
    'the entry was relinked while the snapshot was taken: download it again',
};

const englishOf = (e: StoredEntry) =>
  (
    e.names.find(
      (n) => n.language === 'en' && n.termType !== 'translationAlternative',
    ) ?? e.names.find((n) => n.language === 'en')
  )?.content ?? null;

const refOf = (e: StoredEntry): EntryRef => ({
  uuid: e.uuid,
  anchor: e.anchor ?? null,
  english: englishOf(e),
  wylie: e.names.filter((n) => n.language === 'Bo-Ltn').map((n) => n.content),
  glossMode: e.glossMode === 'marked' ? 'marked' : 'match',
});

const describeRef = (r: EntryRef) =>
  `${r.anchor ?? r.uuid} (${r.english ?? '?'}${r.wylie.length ? `, ${r.wylie.join(', ')}` : ''})`;

function index(entries: readonly StoredEntry[]) {
  const byTibetan = new Map<string, Set<StoredEntry>>();
  const byEnglish = new Map<string, Set<StoredEntry>>();
  const add = (
    map: Map<string, Set<StoredEntry>>,
    k: string,
    e: StoredEntry,
  ) => {
    if (!k) return;
    if (!map.has(k)) map.set(k, new Set());
    map.get(k)?.add(e);
  };
  for (const e of entries) {
    for (const k of tibetanKeys(e.names)) add(byTibetan, k, e);
    for (const n of e.names)
      if (n.language === 'en') add(byEnglish, englishKey(n.content), e);
  }
  return { byTibetan, byEnglish };
}

/** A row's Wylie keys, also read from its script. */
function rowTibetanKeys(row: ParsedRow): string[] {
  const keys = new Set<string>();
  for (const n of row.names) {
    if (n.language !== 'Bo-Ltn') continue;
    keys.add(wylieKey(n.content));
    if (n.contentTransformed) {
      const { ewts, warnings } = toEwtsWithWarnings(n.contentTransformed, {
        finalShad: 'drop',
      });
      if (!warnings.length) keys.add(wylieKey(ewts));
    }
  }
  keys.delete('');
  return [...keys];
}

/** The stored entries a row matches: by Tibetan, narrowed by English when several share it. */
function matchRow(row: ParsedRow, idx: ReturnType<typeof index>) {
  const english = row.english ? englishKey(row.english) : '';
  const byTibetan = new Set<StoredEntry>();
  for (const k of rowTibetanKeys(row))
    for (const e of idx.byTibetan.get(k) ?? []) byTibetan.add(e);
  if (byTibetan.size > 1) {
    const sameEnglish = [...byTibetan].filter((e) =>
      idx.byEnglish.get(english)?.has(e),
    );
    if (sameEnglish.length === 1) return { tibetan: sameEnglish };
  }
  if (byTibetan.size) return { tibetan: [...byTibetan] };
  return { english: [...(idx.byEnglish.get(english) ?? [])] };
}

/**
 * Classify each parsed row against the work's stored entries: new, update,
 * unchanged, or flagged with its reasons. A row matching an entry is never
 * new; one matching several, or matching only by English, is flagged; so
 * are rows matching the same entry as another row. Entries no row matched
 * are listed as missing.
 */
export function compareRows(
  rows: readonly ParsedRow[],
  entries: readonly StoredEntry[],
): Comparison {
  const idx = index(entries);
  const results: RowResult[] = [];
  const claimed = new Map<string, RowResult[]>();
  const newKeys = new Map<string, RowResult[]>();
  for (const row of rows) {
    const result: RowResult = {
      row: row.row,
      english: row.english,
      wylie: row.names
        .filter((n) => n.language === 'Bo-Ltn')
        .map((n) => n.content),
      status: 'flagged',
      reasons: [...row.problems],
      warnings: [...row.warnings],
    };
    results.push(result);
    const match = matchRow(row, idx);
    if (match.tibetan && match.tibetan.length > 1) {
      result.matches = match.tibetan.map(refOf);
      result.reasons.push(
        `matches ${match.tibetan.length} entries: ${result.matches.map(describeRef).join('; ')}`,
      );
      continue;
    }
    if (match.english?.length) {
      result.matches = match.english.map(refOf);
      result.reasons.push(
        `its English matches ${result.matches.map(describeRef).join('; ')}, but not its Tibetan`,
      );
      continue;
    }
    const stored = match.tibetan?.[0];
    if (stored) {
      result.entry = refOf(stored);
      claimed.set(stored.uuid, [...(claimed.get(stored.uuid) ?? []), result]);
      if (result.reasons.length) continue;
      const diff = diffEntry(row, stored);
      result.reasons.push(...diff.problems);
      result.warnings.push(...diff.warnings);
      if (diff.authorityDefinition) result.authorityDefinition = true;
      const fault = diff.changes.length ? authorityFault(stored) : null;
      if (fault) result.reasons.push(UNGUARDED[fault]);
      if (result.reasons.length) continue;
      if (diff.changes.length) {
        result.status = 'update';
        result.changes = diff.changes;
        result.patch = {
          uuid: stored.uuid,
          set: diff.set,
          expect: diff.expect,
        };
      } else result.status = 'unchanged';
      continue;
    }
    if (result.reasons.length) continue;
    const { entry, problems } = newEntry(row);
    result.reasons.push(...problems);
    if (result.reasons.length) continue;
    result.status = 'new';
    result.create = entry;
    const key = `${rowTibetanKeys(row).sort().join('|')}\u0001${englishKey(row.english ?? '')}`;
    newKeys.set(key, [...(newKeys.get(key) ?? []), result]);
  }
  for (const [uuid, same] of claimed) {
    if (same.length < 2) continue;
    const rowsList = same.map((r) => r.row).join(', ');
    for (const r of same) {
      r.status = 'flagged';
      r.reasons.push(
        `rows ${rowsList} all match entry ${r.entry?.anchor ?? uuid}`,
      );
      delete r.patch;
      delete r.changes;
    }
  }
  for (const same of newKeys.values()) {
    if (same.length < 2) continue;
    const rowsList = same.map((r) => r.row).join(', ');
    for (const r of same) {
      r.status = 'flagged';
      r.reasons.push(`rows ${rowsList} give the same term`);
      delete r.create;
    }
  }
  const matched = new Set(
    results.flatMap((r) => [
      ...(r.entry ? [r.entry.uuid] : []),
      ...(r.matches ?? []).map((m) => m.uuid),
    ]),
  );
  const missing = entries.filter((e) => !matched.has(e.uuid)).map(refOf);
  const count = (s: RowStatus) => results.filter((r) => r.status === s).length;
  return {
    rows: results,
    missing,
    summary: {
      rows: results.length,
      flagged: count('flagged'),
      new: count('new'),
      update: count('update'),
      unchanged: count('unchanged'),
      missing: missing.length,
    },
  };
}
