import {
  holds,
  overlaps,
  spansByPassage,
  type GlossaryInstanceRejection,
  type Span,
} from './spans';

const SHY = '­';
const LETTER = '[\\p{L}\\p{M}\\p{N}]';
/** Passage types that are never glossed. */
const SKIP_TYPE = /Header$|^(acknowledgment|abbreviations)$/;
/** Annotations whose text is not glossed: cited titles and mantras. */
export const GLOSSARY_SHELTER_TYPES: ReadonlySet<string> = new Set([
  'inline-title',
  'mantra',
]);

/** The annotation types matching reads; others can be left out of its input. */
export const GLOSSARY_INSTANCE_ANNOTATION_TYPES: readonly string[] = [
  'glossary-instance',
  ...GLOSSARY_SHELTER_TYPES,
  'span',
];

/** A glossary entry of the work: what matching reads. */
export interface GlossaryInstanceTerm {
  /** The entry's root uuid. */
  uuid: string;
  /** The entry's `g-` anchor, as candidates name it. */
  anchor: string;
  english?: string;
  /** Alternative English forms, comma-separated. */
  alternatives?: string;
  /** `marked` entries are not searched for; any other value is `match`. */
  glossMode?: string | null;
}

/** A passage of the work, with its content as stored. */
export interface GlossaryInstancePassage {
  uuid: string;
  anchor: string;
  label?: string | null;
  type?: string | null;
  content: string;
}

/**
 * An annotation matching reads: an existing `glossary-instance` (with the
 * entry's uuid as `glossary`), an `inline-title` or `mantra`, whose text is
 * not glossed, or a `span`, which counts only when its content styles the
 * text foreign. Other types are ignored.
 */
export interface GlossaryInstanceAnnotation {
  /** The passage's uuid. */
  passage: string;
  type: string;
  start: number;
  end: number;
  glossary?: string;
  /** The annotation's content as stored; a `span` needs it. */
  content?: unknown;
}

/** Whether an annotation is a `span` that styles its text foreign. */
export const isForeignSpan = (a: {
  type: string;
  content?: unknown;
}): boolean =>
  a.type === 'span' &&
  Array.isArray(a.content) &&
  a.content.some(
    (c) =>
      typeof c === 'object' &&
      c !== null &&
      (c as Record<string, unknown>)['text-style'] === 'foreign',
  );

/** What `findGlossaryInstances` reads. */
export interface GlossaryInstanceInput {
  terms: GlossaryInstanceTerm[];
  passages: GlossaryInstancePassage[];
  annotations: GlossaryInstanceAnnotation[];
  /** Spans an editor rejected before. */
  rejections?: GlossaryInstanceRejection[];
}

export interface GlossaryInstanceOptions {
  /** Terms with more candidates than this get the `many-hits` flag. */
  many: number;
  /**
   * Report only these entries, by uuid. Every entry is still matched, so the
   * longest match wins as in a whole-work run.
   */
  only?: Iterable<string>;
  /**
   * Report each entry that matches a shared span as a candidate of its own,
   * and an entry's match at the exact span of another entry's instance.
   */
  eachEntry?: boolean;
}

/** One proposed instance: a use of an entry's name in a passage. */
export interface GlossaryInstanceCandidate {
  id: string;
  /** The passage's uuid. */
  passage: string;
  label: string | null;
  start: number;
  end: number;
  text: string;
  /** The entry's anchor. */
  term: string;
  form: string;
  flags: string[];
  alsoMatches?: string[];
  context: string;
}

export interface GlossaryInstanceTermStats {
  term: string;
  english: string | undefined;
  existing: number;
  found: number;
  flags: string[];
}

export interface GlossaryInstanceSummary {
  terms: number;
  /** The anchor of the one entry reported, when `only` names one. */
  onlyTerm?: string;
  /** The anchors of the entries reported, when `only` names several. */
  onlyTerms?: string[];
  glossMode: { available: boolean; marked: number };
  rejections: { remembered: number; applied: number; lapsed: number };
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
  byTerm: GlossaryInstanceTermStats[];
}

interface Hit extends Span {
  term: GlossaryInstanceTerm;
  form: string;
  re: RegExp;
}

interface Kept extends Hit {
  also: Set<string>;
  /** The first hit of each other entry at the same span. */
  others: Hit[];
  overlap: boolean;
}

/** Entries where only a few matches are the term are not searched for. */
const isMarked = (term: GlossaryInstanceTerm) => term.glossMode === 'marked';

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
function nameForms(terms: GlossaryInstanceTerm[]): Hit[] {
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
 * Every use of a glossary entry's names in a work's passages that is not
 * already linked, sheltered or rejected, as candidates for an editor to review.
 */
export function findGlossaryInstances(
  input: GlossaryInstanceInput,
  options: GlossaryInstanceOptions,
): {
  candidates: GlossaryInstanceCandidate[];
  summary: GlossaryInstanceSummary;
} {
  const { terms, passages, annotations } = input;
  const { many, eachEntry } = options;
  const only = options.only ? new Set(options.only) : undefined;
  /** Whether an entry belongs to the run: every entry, or those named. */
  const isMine = (t: GlossaryInstanceTerm) => !only || only.has(t.uuid);
  const mine = (h: Hit) => isMine(h.term);
  const inScope = terms.filter(isMine);
  const scopeByAnchor = new Map(inScope.map((t) => [t.anchor, t]));
  const anchorOf = new Map(terms.map((t) => [t.uuid, t.anchor]));

  const instances = annotations.filter((a) => a.type === 'glossary-instance');
  const existing = spansByPassage(instances);
  const linked = new Set(
    instances.map((a) => `${a.passage}:${a.start}:${a.end}:${a.glossary}`),
  );
  /** Whether a hit is at the exact span of another entry's instance only. */
  const besideInstance = (passage: string, h: Hit) =>
    (existing.get(passage) ?? []).some(
      (r) => r.start === h.start && r.end === h.end,
    ) && !linked.has(`${passage}:${h.start}:${h.end}:${h.term.uuid}`);
  const sheltered = spansByPassage(
    annotations.filter((a) => GLOSSARY_SHELTER_TYPES.has(a.type)),
  );
  const foreign = spansByPassage(annotations.filter(isForeignSpan));

  const remembered = input.rejections ?? [];
  const stored = new Map(passages.map((p) => [p.uuid, p.content]));
  const rejected = new Map<string, GlossaryInstanceRejection[]>();
  for (const r of remembered) {
    if (holds(r, stored.get(r.passage)))
      rejected.set(r.passage, [...(rejected.get(r.passage) ?? []), r]);
  }
  const applied = new Set<GlossaryInstanceRejection>();

  const forms = nameForms(terms);
  const stats = new Map<string, GlossaryInstanceTermStats>(
    inScope.map((t) => [
      t.anchor,
      { term: t.anchor, english: t.english, existing: 0, found: 0, flags: [] },
    ]),
  );
  for (const a of instances) {
    const s = stats.get(anchorOf.get(a.glossary as string) as string);
    if (s) s.existing += 1;
  }
  const termFlags = new Map(inScope.map((t) => [t.anchor, new Set<string>()]));
  const skipped: GlossaryInstanceSummary['skipped'] = {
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
  const candidates: GlossaryInstanceCandidate[] = [];

  for (const p of passages) {
    const hits: Hit[] = [];
    for (const f of forms) {
      for (const m of p.content.matchAll(f.re)) {
        const start = m.index as number;
        hits.push({ ...f, start, end: start + m[0].length });
      }
    }
    // An unlabeled translation passage is the title line (or a lone marker).
    if (p.type === 'translation' && !p.label) {
      skipped.title += hits.filter(mine).length;
      continue;
    }
    if (SKIP_TYPE.test(p.type ?? '')) {
      skipped.passageType += hits.filter(mine).length;
      continue;
    }
    hits.sort(
      (a, b) => b.end - b.start - (a.end - a.start) || a.start - b.start,
    );
    const kept: Kept[] = [];
    const beside: Kept[] = [];
    /** Whether house rules keep any link off the hit's span. */
    const excluded = (h: Hit) =>
      [sheltered, rejected].some((spans) =>
        (spans.get(p.uuid) ?? []).some((r) => overlaps(r, h)),
      );
    for (const h of hits) {
      if ((existing.get(p.uuid) ?? []).some((r) => overlaps(r, h))) {
        if (mine(h)) skipped.annotated += 1;
        if (
          eachEntry &&
          mine(h) &&
          besideInstance(p.uuid, h) &&
          !excluded(h) &&
          !beside.some(
            (b) => b.term.uuid === h.term.uuid && b.start === h.start,
          )
        )
          beside.push({ ...h, also: new Set(), others: [], overlap: false });
        continue;
      }
      if ((sheltered.get(p.uuid) ?? []).some((r) => overlaps(r, h))) {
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
        kept.push({ ...h, also: new Set(), others: [], overlap: false });
      } else if (clash.start === h.start && clash.end === h.end) {
        if (clash.term.uuid !== h.term.uuid) {
          clash.also.add(h.term.anchor);
          if (!clash.others.some((o) => o.term.uuid === h.term.uuid))
            clash.others.push(h);
        }
      } else {
        if (mine(h)) skipped.shorter += 1;
        // An overlap of equal length has no clear winner.
        if (clash.end - clash.start === h.end - h.start) clash.overlap = true;
      }
    }
    const report = (k: Kept) => {
      const flags: string[] = [];
      if (k.also.size || k.overlap) flags.push('ambiguous');
      if ((foreign.get(p.uuid) ?? []).some((r) => overlaps(r, k)))
        flags.push('foreign');
      if (p.type === 'endnotes') flags.push('endnote');
      if (isCommonWord(k.form))
        termFlags.get(k.term.anchor)?.add('common-word');
      candidates.push({
        id: `${p.anchor}:${k.start}`,
        passage: p.uuid,
        label: p.label ?? null,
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
      (stats.get(k.term.anchor) as GlossaryInstanceTermStats).found += 1;
    };
    if (eachEntry) {
      const spans = [...kept, ...beside].sort(
        (a, b) => a.start - b.start || a.end - b.end,
      );
      for (const k of spans) {
        const group = [k, ...k.others];
        for (const g of group.filter(mine)) {
          const also = group.filter((o) => o !== g).map((o) => o.term.anchor);
          report({ ...g, also: new Set(also), others: [], overlap: k.overlap });
        }
      }
      continue;
    }
    for (const match of kept.sort((a, b) => a.start - b.start)) {
      let k = match;
      if (!mine(k)) {
        // A form two entries share is held by the first; an entry of the run
        // that also matches it still has it.
        const member = [...k.also].find((a) => scopeByAnchor.has(a));
        if (!only || member === undefined) continue;
        k = {
          ...k,
          term: scopeByAnchor.get(member) as GlossaryInstanceTerm,
          also: new Set([
            k.term.anchor,
            ...[...k.also].filter((a) => a !== member),
          ]),
        };
      }
      report(k);
    }
  }

  for (const s of stats.values()) {
    if (s.found > many) termFlags.get(s.term)?.add('many-hits');
    s.flags = [...(termFlags.get(s.term) ?? [])];
  }
  const count = (f: string) =>
    candidates.filter((c) => c.flags.includes(f)).length;
  const reported = only ? inScope.map((t) => t.anchor) : undefined;
  const summary: GlossaryInstanceSummary = {
    terms: inScope.length,
    ...(reported && only?.size === 1 && reported.length === 1
      ? { onlyTerm: reported[0] }
      : reported
        ? { onlyTerms: reported }
        : {}),
    glossMode: {
      // Terms read before the field existed carry no mode at all.
      available: terms.some((t) => 'glossMode' in t),
      marked: inScope.filter(isMarked).length,
    },
    rejections: {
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
