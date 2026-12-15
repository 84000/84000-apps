import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  findGlossaryInstances,
  type GlossaryInstanceAnnotation,
  type GlossaryInstanceCandidate,
  type GlossaryInstanceSummary,
  type GlossaryInstanceTerm,
} from '@eightyfourthousand/data-access/ops';
import { readJsonl, readRows } from './files';
import { readRejections, rejectionsPath } from './rejections';

/** Annotations whose text is not glossed: cited titles and mantras. */
const SHELTER_TYPES = new Set(['inline-title', 'mantra']);

/** A glossary entry, as `raw/glossary.jsonl` holds it: what matching reads. */
export type Term = GlossaryInstanceTerm;

/** One proposed instance: a use of an entry's name in a passage. */
export type Candidate = GlossaryInstanceCandidate;

/** `find`'s summary, with the snapshot and rejections file it read. */
export type Summary = Omit<GlossaryInstanceSummary, 'rejections'> & {
  snapshot: string;
  rejections: GlossaryInstanceSummary['rejections'] & { file: string };
};

export interface FindOptions {
  /** Terms with more candidates than this get the `many-hits` flag. */
  many: number;
  /** Run on the entry with this anchor only. */
  only?: string;
  /** The rejections file, when not the work's own. */
  rejections?: string;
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
  const raw = readJsonl<{ uuid: string; anchor: string; content: string }>(
    join(snap, 'raw/passages.jsonl'),
  );
  if (!raw.length) throw new Error(`No raw/passages.jsonl in ${snap}`);
  const term = only ? terms.find((t) => t.anchor === only) : undefined;
  if (only && !term) throw new Error(`No term ${only} in ${snap}`);
  const info = new Map(
    readRows(join(snap, 'anchors.tsv')).map((r) => [r['anchor'], r]),
  );
  const passages = raw.map((p) => ({
    ...p,
    label: info.get(p.anchor)?.['label'],
    type: info.get(p.anchor)?.['type'],
  }));
  // The annotation files name passages and entries by anchor.
  const passageUuid = new Map(passages.map((p) => [p.anchor, p.uuid]));
  const termUuid = new Map(terms.map((t) => [t.anchor, t.uuid]));
  const annotations: GlossaryInstanceAnnotation[] = [];
  const add = (
    row: { passage?: unknown; start?: unknown; end?: unknown },
    type: string,
    glossary?: string,
  ) => {
    // A row for a passage not in the snapshot still counts for its entry.
    const anchor = row.passage as string;
    annotations.push({
      passage: passageUuid.get(anchor) ?? anchor,
      type,
      start: Number(row.start),
      end: Number(row.end),
      ...(glossary === undefined ? {} : { glossary }),
    });
  };
  for (const row of readRows(
    join(snap, 'annotations/glossary-instances.tsv'),
  )) {
    add(row, 'glossary-instance', termUuid.get(row['term'] as string) ?? '');
  }
  for (const a of readJsonl<{
    type: string;
    passage: string;
    start: number;
    end: number;
    content?: Record<string, unknown>[];
  }>(join(snap, 'annotations/annotations.jsonl'))) {
    if (SHELTER_TYPES.has(a.type)) add(a, a.type);
    else if (
      a.type === 'span' &&
      (a.content ?? []).some((c) => c['text-style'] === 'foreign')
    )
      add(a, 'span');
  }

  const file = rejectionsPath(snap, options.rejections);
  const { candidates, summary } = findGlossaryInstances(
    { terms, passages, annotations, rejections: readRejections(file) },
    { many, ...(term ? { only: [term.uuid] } : {}) },
  );
  return {
    candidates,
    summary: {
      snapshot: resolve(snap),
      ...summary,
      rejections: { file, ...summary.rejections },
    },
  };
}
