import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  overlaps,
  readJsonl,
  readRows,
  spansByPassage,
  type Span,
} from './files';
import {
  holds,
  readRejections,
  rejectionsPath,
  type Rejection,
} from './rejections';

const SHY = '­';
const LETTER = '[\\p{L}\\p{M}\\p{N}]';
/** Passage types that are never glossed. */
const SKIP_TYPE = /Header$|^(acknowledgment|abbreviations)$/;
/** Annotations whose text is not glossed: cited titles and mantras. */
const SHELTER_TYPES = new Set(['inline-title', 'mantra']);

/** A glossary entry, as `raw/glossary.jsonl` holds it: what matching reads. */
export interface Term {
  uuid: string;
  anchor: string;
  english?: string;
  alternatives?: string;
  glossMode?: string | null;
}

interface Passage {
  uuid: string;
  anchor: string;
  content: string;
}

interface Hit extends Span {
  term: Term;
  form: string;
  re: RegExp;
}

interface Kept extends Hit {
  also: Set<string>;
  overlap: boolean;
}

/** One proposed instance: a use of an entry's name in a passage. */
export interface Candidate {
  id: string;
  passage: string;
  label: string | null;
  start: number;
  end: number;
  text: string;
  term: string;
  form: string;
  flags: string[];
  alsoMatches?: string[];
  context: string;
}

interface TermStats {
  term: string;
  english: string | undefined;
  existing: number;
  found: number;
  flags: string[];
}

export interface Summary {
  snapshot: string;
  terms: number;
  onlyTerm?: string;
  glossMode: { available: boolean; marked: number };
  rejections: {
    file: string;
    remembered: number;
    applied: number;
    lapsed: number;
  };
  passages: number;
  candidates: number;
  ambiguous: number;
  foreign: number;
  endnotes: number;
  flaggedTerms: number;
  skipped: {
    passageType: number;
    title: number;
    annotated: number;
    sheltered: number;
    rejected: number;
    shorter: number;
    terms: { term: string; english: string | undefined; reason: string }[];
  };
  byTerm: TermStats[];
}

export interface FindOptions {
  /** Terms with more candidates than this get the `many-hits` flag. */
  many: number;
  /** Run on the entry with this anchor only. */
  only?: string;
  /** The rejections file, when not the work's own. */
  rejections?: string;
}

/** Entries where only a few matches are the term are not searched for. */
const isMarked = (term: Term) => term.glossMode === 'marked';

/** A whole-word, case-insensitive match, with soft hyphens inside and an s/es plural. */
const formRegex = (form: string) => {
  const chars = [...form].map((ch) =>
    /\s/.test(ch) ? `[\\s${SHY}]+` : ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
  );
  return new RegExp(
    `(?<!${LETTER}${SHY}*)${chars.join(`${SHY}*`)}(?:${SHY}*e?s)?(?!${SHY}*${LETTER})`,
    'giu',
  );
};

/** Plain lowercase single words, such as "lord" or "action", are often used in another sense. */
const isCommonWord = (form: string) => /^[a-z]+$/.test(form);

/** The names each entry is searched by: its English and its alternatives. */
function nameForms(terms: Term[]): Hit[] {
  const forms: Hit[] = [];
  for (const t of terms) {
    if (isMarked(t)) continue;
    const names = [t.english, ...(t.alternatives ?? '').split(/,\s+/)]
      .map((f) => (f ?? '').replaceAll(SHY, '').trim())
      .filter(Boolean);
    for (const form of new Set(names.map((f) => f.toLowerCase()))) {
      const original = names.find((f) => f.toLowerCase() === form) as string;
      forms.push({
        term: t,
        form: original,
        re: formRegex(original),
        start: 0,
        end: 0,
      });
    }
  }
  return forms;
}

/**
 * Every use of a glossary entry's names in an unpacked work snapshot that is
 * not already linked, sheltered or rejected, as proposed instances.
 */
export function findInstances(
  snap: string,
  options: FindOptions,
): { candidates: Candidate[]; summary: Summary } {
  const { many, only } = options;
  if (!existsSync(snap)) throw new Error(`Snapshot folder not found: ${snap}`);
  const terms = readJsonl<Term>(join(snap, 'raw/glossary.jsonl'));
  const passages = readJsonl<Passage>(join(snap, 'raw/passages.jsonl'));
  if (!passages.length) throw new Error(`No raw/passages.jsonl in ${snap}`);
  if (only && !terms.some((t) => t.anchor === only))
    throw new Error(`No term ${only} in ${snap}`);
  /** Whether a match belongs to the run: every entry, or the one named. */
  const mine = (h: Hit) => !only || h.term.anchor === only;
  const inScope = terms.filter((t) => !only || t.anchor === only);
  const info = new Map(
    readRows(join(snap, 'anchors.tsv')).map((r) => [r['anchor'], r]),
  );
  const instances = readRows(join(snap, 'annotations/glossary-instances.tsv'));
  const existing = spansByPassage(instances);
  const other = readJsonl<{
    type: string;
    passage: string;
    start: number;
    end: number;
    content?: Record<string, unknown>[];
  }>(join(snap, 'annotations/annotations.jsonl'));
  const sheltered = spansByPassage(
    other.filter((a) => SHELTER_TYPES.has(a.type)),
  );
  const foreign = spansByPassage(
    other.filter(
      (a) =>
        a.type === 'span' &&
        (a.content ?? []).some((c) => c['text-style'] === 'foreign'),
    ),
  );

  const rejectionsFile = rejectionsPath(snap, options.rejections);
  const remembered = readRejections(rejectionsFile);
  const stored = new Map(passages.map((p) => [p.uuid, p.content]));
  const rejected = new Map<string, Rejection[]>();
  for (const r of remembered) {
    if (holds(r, stored.get(r.passage)))
      rejected.set(r.passage, [...(rejected.get(r.passage) ?? []), r]);
  }
  const applied = new Set<Rejection>();

  const forms = nameForms(terms);
  const stats = new Map<string, TermStats>(
    inScope.map((t) => [
      t.anchor,
      { term: t.anchor, english: t.english, existing: 0, found: 0, flags: [] },
    ]),
  );
  for (const row of instances) {
    const s = stats.get(row['term'] as string);
    if (s) s.existing += 1;
  }
  const termFlags = new Map(inScope.map((t) => [t.anchor, new Set<string>()]));
  const skipped: Summary['skipped'] = {
    passageType: 0,
    title: 0,
    annotated: 0,
    sheltered: 0,
    rejected: 0,
    shorter: 0,
    terms: inScope
      .filter(isMarked)
      .map((t) => ({ term: t.anchor, english: t.english, reason: 'marked' })),
  };
  const candidates: Candidate[] = [];

  for (const p of passages) {
    const meta = info.get(p.anchor) ?? {};
    const hits: Hit[] = [];
    for (const f of forms) {
      for (const m of p.content.matchAll(f.re)) {
        const start = m.index as number;
        hits.push({ ...f, start, end: start + m[0].length });
      }
    }
    // An unlabeled translation passage is the title line (or a lone marker).
    if (meta['type'] === 'translation' && !meta['label']) {
      skipped.title += hits.filter(mine).length;
      continue;
    }
    if (SKIP_TYPE.test(meta['type'] ?? '')) {
      skipped.passageType += hits.filter(mine).length;
      continue;
    }
    hits.sort(
      (a, b) => b.end - b.start - (a.end - a.start) || a.start - b.start,
    );
    const kept: Kept[] = [];
    for (const h of hits) {
      if ((existing.get(p.anchor) ?? []).some((r) => overlaps(r, h))) {
        if (mine(h)) skipped.annotated += 1;
        continue;
      }
      if ((sheltered.get(p.anchor) ?? []).some((r) => overlaps(r, h))) {
        if (mine(h)) skipped.sheltered += 1;
        continue;
      }
      // A rejected span is not a term use, for any entry.
      const reject = (rejected.get(p.uuid) ?? []).find((r) => overlaps(r, h));
      if (reject) {
        if (mine(h)) {
          skipped.rejected += 1;
          applied.add(reject);
        }
        continue;
      }
      const clash = kept.find((k) => overlaps(k, h));
      if (!clash) {
        kept.push({ ...h, also: new Set(), overlap: false });
      } else if (clash.start === h.start && clash.end === h.end) {
        if (clash.term.uuid !== h.term.uuid) clash.also.add(h.term.anchor);
      } else {
        if (mine(h)) skipped.shorter += 1;
        // An overlap of equal length has no clear winner.
        if (clash.end - clash.start === h.end - h.start) clash.overlap = true;
      }
    }
    for (const match of kept.sort((a, b) => a.start - b.start)) {
      let k = match;
      if (!mine(k)) {
        // A form two entries share is held by the first; the other still has it.
        if (!only || !k.also.has(only)) continue;
        k = {
          ...k,
          term: inScope[0],
          also: new Set([
            k.term.anchor,
            ...[...k.also].filter((a) => a !== only),
          ]),
        };
      }
      const flags: string[] = [];
      if (k.also.size || k.overlap) flags.push('ambiguous');
      if ((foreign.get(p.anchor) ?? []).some((r) => overlaps(r, k)))
        flags.push('foreign');
      if (meta['type'] === 'endnotes') flags.push('endnote');
      if (isCommonWord(k.form))
        termFlags.get(k.term.anchor)?.add('common-word');
      candidates.push({
        id: `${p.anchor}:${k.start}`,
        passage: p.uuid,
        label: meta['label'] ?? null,
        start: k.start,
        end: k.end,
        text: p.content.slice(k.start, k.end),
        term: k.term.anchor,
        form: k.form,
        flags,
        ...(k.also.size ? { alsoMatches: [...k.also] } : {}),
        context: p.content
          .slice(Math.max(0, k.start - 60), k.end + 60)
          .replaceAll(SHY, ''),
      });
      (stats.get(k.term.anchor) as TermStats).found += 1;
    }
  }

  for (const s of stats.values()) {
    if (s.found > many) termFlags.get(s.term)?.add('many-hits');
    s.flags = [...(termFlags.get(s.term) ?? [])];
  }
  const count = (f: string) =>
    candidates.filter((c) => c.flags.includes(f)).length;
  const summary: Summary = {
    snapshot: resolve(snap),
    terms: inScope.length,
    ...(only ? { onlyTerm: only } : {}),
    glossMode: {
      // A snapshot from before the field existed lists no modes at all.
      available: terms.some((t) => 'glossMode' in t),
      marked: inScope.filter(isMarked).length,
    },
    rejections: {
      file: rejectionsFile,
      remembered: remembered.length,
      applied: applied.size,
      lapsed: remembered.filter((r) => !holds(r, stored.get(r.passage))).length,
    },
    passages: passages.length,
    candidates: candidates.length,
    ambiguous: count('ambiguous'),
    foreign: count('foreign'),
    endnotes: count('endnote'),
    flaggedTerms: [...stats.values()].filter((s) => s.flags.length).length,
    skipped,
    byTerm: [...stats.values()]
      .filter((s) => s.found)
      .sort((a, b) => b.found - a.found),
  };
  return { candidates, summary };
}
