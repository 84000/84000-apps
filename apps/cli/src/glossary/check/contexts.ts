/**
 * Where a work's glossary entries occur: each entry's first instances, in
 * passage order, with the plain text around them. Read from the snapshot's
 * `annotations/glossary-instances.tsv` and `raw/passages.jsonl`.
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { removeSoftHyphens } from '@eightyfourthousand/lib-utils/string';
import { readTsv } from '../../tibetan/corpus';

/** Instances given per entry. */
export const MAX_CONTEXTS = 3;
/** About how many characters of text a context gives. */
export const CONTEXT_CHARS = 200;

export interface Context {
  passage: string;
  label: string;
  text: string;
}

/** What the snapshot holds for contexts; a layer left out of the download is missing. */
export interface ContextIndex {
  /** False when the snapshot has no instances file. */
  instances: boolean;
  /** False when it has no passages file: contexts then give the instance's own text. */
  passages: boolean;
  /** An entry's contexts by its `g-` anchor; empty when it has none. */
  of: (anchor: string) => Context[];
}

const clean = (s: string) => removeSoftHyphens(s).replace(/\s+/g, ' ').trim();

/**
 * About `CONTEXT_CHARS` of `content` around `start`..`end`, cut at word
 * boundaries, with an ellipsis where it is cut.
 */
export function contextText(content: string, start: number, end: number) {
  const pad = Math.max(0, Math.floor((CONTEXT_CHARS - (end - start)) / 2));
  let from = Math.max(0, start - pad);
  let to = Math.min(content.length, end + pad);
  if (from > 0) {
    const space = content.indexOf(' ', from);
    if (space >= 0 && space < start) from = space + 1;
  }
  if (to < content.length) {
    const space = content.lastIndexOf(' ', to);
    if (space >= end) to = space;
  }
  return `${from > 0 ? '…' : ''}${clean(content.slice(from, to))}${to < content.length ? '…' : ''}`;
}

/** The snapshot's instances, indexed by entry anchor, first `MAX_CONTEXTS` each. */
export function readContexts(tree: string): ContextIndex {
  const tsv = join(tree, 'annotations', 'glossary-instances.tsv');
  const jsonl = join(tree, 'raw', 'passages.jsonl');
  const passages = new Map<string, { order: number; content: string }>();
  if (existsSync(jsonl))
    readFileSync(jsonl, 'utf8')
      .split('\n')
      .filter(Boolean)
      .forEach((line, order) => {
        const p = JSON.parse(line) as { anchor: string; content?: string };
        passages.set(p.anchor, { order, content: p.content ?? '' });
      });
  const rows = existsSync(tsv) ? readTsv(tsv) : [];
  // The file is written in reading order; passage order, when the
  // passages are there, makes sure of it.
  const order = (r: Record<string, string>) =>
    passages.get(r.passage)?.order ?? Number.MAX_SAFE_INTEGER;
  const sorted = passages.size
    ? rows
        .map((r, i) => ({ r, i }))
        .sort(
          (a, b) =>
            order(a.r) - order(b.r) ||
            Number(a.r.start) - Number(b.r.start) ||
            a.i - b.i,
        )
        .map(({ r }) => r)
    : rows;
  const byAnchor = new Map<string, Context[]>();
  for (const r of sorted) {
    const list = byAnchor.get(r.term) ?? [];
    byAnchor.set(r.term, list);
    if (list.length >= MAX_CONTEXTS) continue;
    const content = passages.get(r.passage)?.content;
    const start = Number(r.start);
    const end = Number(r.end);
    list.push({
      passage: r.passage,
      label: r.label,
      text:
        content !== undefined && end <= content.length
          ? contextText(content, start, end)
          : clean(r.text),
    });
  }
  return {
    instances: existsSync(tsv),
    passages: existsSync(jsonl),
    of: (anchor) => byAnchor.get(anchor) ?? [],
  };
}
