import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import {
  buildGlossaryInstanceReview,
  mergeGlossaryInstanceReview,
  type GlossaryInstanceReview,
  type GlossaryInstanceReviewTerm,
  type GlossaryInstanceReviewTibetan,
  type GlossaryInstanceTerm,
} from '@eightyfourthousand/data-access/ops';
import { fromEwts } from '@eightyfourthousand/lib-tibetan';
import { readInstanceSnapshot } from './snapshot';

/** A `raw/glossary.jsonl` record: what matching reads, with the entry's names. */
type GlossaryRecord = GlossaryInstanceTerm & {
  workUuid?: string;
  names?: {
    language: string | null;
    content: string;
    contentTransformed: string | null;
  }[];
};

/** What `review` reports about the document it built. */
export interface ReviewStats {
  rows: number;
  existing: number;
  new: number;
  entries: number;
  entriesWithoutRows: number;
  flags: { [flag: string]: number };
  /** Existing links to an entry not in the work's glossary, left out. */
  unresolved?: number;
  previous?: { carried: number; lapsed: number; kept: number };
}

/** Every file under `dir`, depth first. */
const filesUnder = (dir: string): string[] =>
  readdirSync(dir)
    .sort()
    .flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? filesUnder(path) : [path];
    });

/**
 * Each aligned passage's Tibetan, by anchor, from the snapshot's `tibetan/`
 * files: lines of `[p-<id> <label>] F.12 <tibetan>`, joined where an anchor
 * has more than one.
 */
function readAlignedTibetan(snap: string): Map<string, string> {
  const dir = join(snap, 'tibetan');
  const out = new Map<string, string>();
  if (!existsSync(dir)) return out;
  for (const file of filesUnder(dir)) {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const m = /^\[(\S+?)(?: [^\]]*)?\]\s*(.*)$/.exec(line);
      if (!m) continue;
      const text = m[2].replace(/^F\.\d+(?:[–-]\d+)?\s*/, '');
      const before = out.get(m[1]);
      out.set(m[1], before === undefined ? text : `${before} ${text}`);
    }
  }
  return out;
}

/** `bo:` and `wylie:` of each term in `glossary.md`, by anchor. */
function glossaryMdTibetan(snap: string) {
  const path = join(snap, 'glossary.md');
  const out = new Map<string, GlossaryInstanceReviewTibetan>();
  if (!existsSync(path)) return out;
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const m = /^\[(g-\S+?)(?: [^\]]*)?\]\s*(.*)$/.exec(line);
    if (!m) continue;
    const field = (key: string) =>
      m[2]
        .split(' | ')
        .find((f) => f.startsWith(`${key}: `))
        ?.slice(key.length + 2)
        .trim() || null;
    const name = { wylie: field('wylie'), script: field('bo') };
    if (name.wylie || name.script) out.set(m[1], name);
  }
  return out;
}

/** A name with its script, converted from Wylie where it has none. */
const withScript = (
  name: GlossaryInstanceReviewTibetan,
): GlossaryInstanceReviewTibetan =>
  name.script?.trim() || !name.wylie?.trim()
    ? name
    : { ...name, script: fromEwts(name.wylie) || null };

/**
 * An entry's Tibetan names: its Tibetan names, else what `glossary.md` lists,
 * each with a script to search for.
 */
function tibetanOf(
  t: GlossaryRecord,
  fallback: Map<string, GlossaryInstanceReviewTibetan>,
): GlossaryInstanceReviewTibetan[] {
  const names = (t.names ?? [])
    .filter((n) => /^bo/i.test(n.language ?? ''))
    .map((n) =>
      withScript(
        /ltn/i.test(n.language ?? '')
          ? { wylie: n.content, script: n.contentTransformed }
          : { wylie: null, script: n.content },
      ),
    );
  if (names.some((n) => n.script?.trim())) return names;
  const md = fallback.get(t.anchor);
  return md ? [withScript(md)] : names;
}

/** The work's uuid and Toh, from the manifest, else the folder's name. */
function workOf(snap: string, terms: GlossaryRecord[]) {
  const path = join(snap, 'manifest.json');
  const manifest = existsSync(path)
    ? (JSON.parse(readFileSync(path, 'utf8')) as {
        workUuid?: string;
        tohs?: string[];
      })
    : {};
  return {
    uuid: manifest.workUuid ?? terms.find((t) => t.workUuid)?.workUuid ?? null,
    toh: manifest.tohs?.[0] ?? basename(resolve(snap)),
  };
}

/**
 * The review document for an unpacked work snapshot, merged with an earlier
 * one when `previous` names its file.
 */
export function buildReview(
  snap: string,
  previous?: string,
): { review: GlossaryInstanceReview; stats: ReviewStats } {
  const { terms, passages, instances, annotations } =
    readInstanceSnapshot<GlossaryRecord>(snap);
  const md = glossaryMdTibetan(snap);
  const reviewTerms: GlossaryInstanceReviewTerm[] = terms.map((t) => ({
    uuid: t.uuid,
    anchor: t.anchor,
    english: t.english,
    alternatives: t.alternatives,
    glossMode: t.glossMode,
    tibetan: tibetanOf(t, md),
  }));
  const byAnchor = readAlignedTibetan(snap);
  const tibetan = new Map(
    passages
      .filter((p) => byAnchor.has(p.anchor))
      .map((p) => [p.uuid, byAnchor.get(p.anchor) as string]),
  );
  let review = buildGlossaryInstanceReview({
    work: workOf(snap, terms),
    terms: reviewTerms,
    passages,
    instances,
    annotations,
    tibetan,
  });
  let merged: ReviewStats['previous'];
  if (previous) {
    if (!existsSync(previous))
      throw new Error(`Previous review not found: ${previous}`);
    const old = JSON.parse(
      readFileSync(previous, 'utf8'),
    ) as GlossaryInstanceReview;
    const result = mergeGlossaryInstanceReview(review, old, passages);
    review = result.review;
    merged = {
      carried: result.carried,
      lapsed: result.lapsed,
      kept: result.kept,
    };
  }
  const flags: ReviewStats['flags'] = {};
  for (const r of review.rows)
    for (const f of r.flags) flags[f] = (flags[f] ?? 0) + 1;
  const withRows = new Set(review.rows.map((r) => r.entry));
  const known = new Set(terms.map((t) => t.uuid));
  const unresolved = instances.filter((i) => !known.has(i.glossary)).length;
  return {
    review,
    stats: {
      rows: review.rows.length,
      existing: review.rows.filter((r) => r.annotation !== null).length,
      new: review.rows.filter((r) => r.annotation === null).length,
      entries: review.entries.length,
      entriesWithoutRows: review.entries.filter((e) => !withRows.has(e.uuid))
        .length,
      flags,
      ...(unresolved ? { unresolved } : {}),
      ...(merged ? { previous: merged } : {}),
    },
  };
}
