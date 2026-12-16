import {
  isEndnote,
  isFrontBackMatter,
  isInCompound,
  isInsideAny,
  isProperNameInLowercase,
  matchTibetan,
  sharedSpanKeys,
  spanKey,
  tibetanFormsFor,
} from './checks';
import {
  findGlossaryInstances,
  isForeignSpan,
  type GlossaryInstanceAnnotation,
  type GlossaryInstancePassage,
  type GlossaryInstanceTerm,
} from './find';
import {
  GLOSSARY_INSTANCE_REVIEW_FLAGS,
  GLOSSARY_INSTANCE_REVIEW_FORMAT,
  glossaryInstanceRowId,
  type GlossaryInstanceReview,
  type GlossaryInstanceReviewEntry,
  type GlossaryInstanceReviewFlag,
  type GlossaryInstanceReviewRow,
  type GlossaryInstanceReviewTibetan,
} from './review-types';
import { spansByPassage } from './spans';

const SHY = '­';

/**
 * Tibetan as the checks compare it: composed, without zero-width characters,
 * and with whitespace between syllables read as a tsheg, as where aligned
 * segments are joined.
 */
const normalizeTibetan = (text: string) =>
  text
    .normalize('NFC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(
      /(?<=[\u0F40-\u0FBC])[\s\u0F0B]*\s[\s\u0F0B]*(?=[\u0F40-\u0FBC])/g,
      '\u0F0B',
    );

/** An entry of the work, with its Tibetan names. */
export interface GlossaryInstanceReviewTerm extends GlossaryInstanceTerm {
  tibetan: GlossaryInstanceReviewTibetan[];
}

/** A glossary instance already in the work. */
export interface GlossaryInstanceReviewInstance {
  /** The annotation's uuid. */
  uuid: string;
  /** The passage's uuid. */
  passage: string;
  start: number;
  end: number;
  /** The entry's root uuid. */
  glossary: string;
  /** The text it covers and its passage's label, for a passage not read. */
  text?: string;
  label?: string | null;
}

/** What `buildGlossaryInstanceReview` reads. */
export interface GlossaryInstanceReviewInput {
  work: { uuid: string | null; toh: string };
  terms: GlossaryInstanceReviewTerm[];
  /** The work's passages, in reading order. */
  passages: GlossaryInstancePassage[];
  instances: GlossaryInstanceReviewInstance[];
  /** Cited titles, mantras and spans, which matching reads. */
  annotations: GlossaryInstanceAnnotation[];
  /** Each aligned passage's Tibetan, by passage uuid. */
  tibetan: ReadonlyMap<string, string>;
}

/** The context shown around a span. */
const contextOf = (content: string, start: number, end: number) =>
  content.slice(Math.max(0, start - 60), end + 60).replaceAll(SHY, '');

/** The review entry for a term. */
const entryOf = (
  t: GlossaryInstanceReviewTerm,
): GlossaryInstanceReviewEntry => ({
  uuid: t.uuid,
  english: t.english ?? '',
  alternatives: (t.alternatives ?? '')
    .split(',')
    .map((a) => a.trim())
    .filter(Boolean),
  tibetan: t.tibetan,
  mode: t.glossMode === 'marked' ? 'marked' : 'match',
  status: null,
});

/**
 * Sort rows into reading order: by passage, then span, existing instances
 * before new matches, then by entry order.
 */
export function sortGlossaryInstanceRows(
  rows: GlossaryInstanceReviewRow[],
  passageOrder: ReadonlyMap<string, number>,
  entryOrder: ReadonlyMap<string, number>,
): GlossaryInstanceReviewRow[] {
  const at = (m: ReadonlyMap<string, number>, k: string) =>
    m.get(k) ?? Number.MAX_SAFE_INTEGER;
  return [...rows].sort(
    (a, b) =>
      at(passageOrder, a.passage) - at(passageOrder, b.passage) ||
      a.start - b.start ||
      a.end - b.end ||
      Number(a.annotation === null) - Number(b.annotation === null) ||
      at(entryOrder, a.entry) - at(entryOrder, b.entry),
  );
}

/**
 * The review document for a work: a row for every existing instance and
 * every new match of every entry, one per entry where entries share a span,
 * with the checks each fails as flags. Nothing is suggested or decided.
 */
export function buildGlossaryInstanceReview(
  input: GlossaryInstanceReviewInput,
): GlossaryInstanceReview {
  const { terms, passages, instances, annotations, tibetan } = input;
  const passageBy = new Map(passages.map((p) => [p.uuid, p]));
  const termByAnchor = new Map(terms.map((t) => [t.anchor, t]));
  const termByUuid = new Map(terms.map((t) => [t.uuid, t]));

  const rows: GlossaryInstanceReviewRow[] = [];
  const seen = new Set<string>();
  const add = (
    row: Omit<GlossaryInstanceReviewRow, 'id' | 'flags' | 'context'>,
  ) => {
    // A link to an entry not in the glossary has nowhere to be listed.
    if (!termByUuid.has(row.entry)) return;
    const id = glossaryInstanceRowId(
      row.passage,
      row.start,
      row.end,
      row.entry,
    );
    if (seen.has(id)) return;
    seen.add(id);
    const content = passageBy.get(row.passage)?.content;
    rows.push({
      id,
      ...row,
      context:
        content === undefined ? '' : contextOf(content, row.start, row.end),
      flags: [],
    });
  };

  for (const i of instances) {
    const p = passageBy.get(i.passage);
    add({
      passage: i.passage,
      label: p ? (p.label ?? null) : (i.label ?? null),
      type: p ? (p.type ?? null) : null,
      start: i.start,
      end: i.end,
      text: p ? p.content.slice(i.start, i.end) : (i.text ?? ''),
      entry: i.glossary,
      annotation: i.uuid,
    });
  }

  const { candidates } = findGlossaryInstances(
    {
      terms,
      passages,
      annotations: [
        ...instances.map((i) => ({ ...i, type: 'glossary-instance' })),
        ...annotations,
      ],
    },
    { many: Number.POSITIVE_INFINITY, eachEntry: true },
  );
  for (const c of candidates) {
    const p = passageBy.get(c.passage) as GlossaryInstancePassage;
    add({
      passage: c.passage,
      label: c.label,
      type: p.type ?? null,
      start: c.start,
      end: c.end,
      text: c.text,
      entry: (termByAnchor.get(c.term) as GlossaryInstanceTerm).uuid,
      annotation: null,
    });
  }

  const shared = sharedSpanKeys(
    rows.map((r) => ({ ...r, passageUuid: r.passage })),
  );
  const foreign = spansByPassage(annotations.filter(isForeignSpan));
  const forms = new Map(
    terms.map((t) => [
      t.uuid,
      tibetanFormsFor(
        t.tibetan
          .map((n) => normalizeTibetan(n.script ?? ''))
          .filter((s) => s.trim()),
      ),
    ]),
  );
  for (const row of rows) {
    const flags = new Set<GlossaryInstanceReviewFlag>();
    const p = passageBy.get(row.passage);
    const term = termByUuid.get(row.entry);
    const tibetanForms = forms.get(row.entry) ?? [];
    if (tibetanForms.length) {
      const aligned =
        normalizeTibetan(tibetan.get(row.passage) ?? '').trim() || null;
      const { status } = matchTibetan(tibetanForms, aligned);
      if (status === 'not-aligned') flags.add('not-aligned');
      if (status === 'not-found') flags.add('tibetan-not-found');
    }
    if (shared.has(spanKey({ ...row, passageUuid: row.passage })))
      flags.add('shared-span');
    if (term?.english && isProperNameInLowercase(term.english, row.text))
      flags.add('proper-lowercase');
    if (p && isInCompound(p.content, row.start, row.end)) flags.add('compound');
    if (isInsideAny(foreign.get(row.passage), row.start, row.end))
      flags.add('foreign');
    if (isEndnote(row)) flags.add('endnote');
    else if (row.type !== null && isFrontBackMatter(row))
      flags.add('front-back');
    row.flags = GLOSSARY_INSTANCE_REVIEW_FLAGS.filter((f) => flags.has(f));
  }

  return {
    formatVersion: GLOSSARY_INSTANCE_REVIEW_FORMAT,
    work: input.work,
    revision: 0,
    entries: terms.map(entryOf),
    rows: sortGlossaryInstanceRows(
      rows,
      new Map(passages.map((p, i) => [p.uuid, i])),
      new Map(terms.map((t, i) => [t.uuid, i])),
    ),
  };
}
