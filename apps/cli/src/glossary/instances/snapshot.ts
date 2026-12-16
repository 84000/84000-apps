import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  GLOSSARY_SHELTER_TYPES,
  type GlossaryInstanceAnnotation,
  type GlossaryInstancePassage,
  type GlossaryInstanceTerm,
} from '@eightyfourthousand/data-access/ops';
import { readJsonl, readRows } from './files';

/** One row of `annotations/glossary-instances.tsv`, resolved. */
export interface SnapshotInstance {
  /** The annotation's uuid. */
  uuid: string;
  /** The passage's uuid, or its anchor when the snapshot lacks it. */
  passage: string;
  start: number;
  end: number;
  /** The entry's uuid; `''` when the snapshot could not resolve it. */
  glossary: string;
  text: string;
  label: string | null;
}

/** What matching reads from an unpacked work snapshot. */
export interface InstanceSnapshot<T extends GlossaryInstanceTerm> {
  terms: T[];
  /** The passages, in reading order, with their labels and types. */
  passages: GlossaryInstancePassage[];
  instances: SnapshotInstance[];
  /** Cited titles, mantras and spans. */
  annotations: GlossaryInstanceAnnotation[];
}

/**
 * Read an unpacked work snapshot's terms, passages and annotations, naming
 * passages and entries by uuid. Throws when the folder or its passages are
 * missing.
 */
export function readInstanceSnapshot<T extends GlossaryInstanceTerm>(
  snap: string,
): InstanceSnapshot<T> {
  if (!existsSync(snap)) throw new Error(`Snapshot folder not found: ${snap}`);
  const terms = readJsonl<T>(join(snap, 'raw/glossary.jsonl'));
  const raw = readJsonl<{ uuid: string; anchor: string; content: string }>(
    join(snap, 'raw/passages.jsonl'),
  );
  if (!raw.length) throw new Error(`No raw/passages.jsonl in ${snap}`);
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
  // A row for a passage not in the snapshot still counts for its entry.
  const passageOf = (anchor: unknown) =>
    passageUuid.get(anchor as string) ?? (anchor as string);

  const instances = readRows(
    join(snap, 'annotations/glossary-instances.tsv'),
  ).map((row) => ({
    uuid: row['uuid'] ?? '',
    passage: passageOf(row['passage']),
    start: Number(row['start']),
    end: Number(row['end']),
    glossary: termUuid.get(row['term'] as string) ?? '',
    text: row['text'] ?? '',
    label: row['label'] ?? null,
  }));
  const annotations: GlossaryInstanceAnnotation[] = [];
  for (const a of readJsonl<{
    type: string;
    passage: string;
    start: number;
    end: number;
    content?: unknown;
  }>(join(snap, 'annotations/annotations.jsonl'))) {
    // Instances come from glossary-instances.tsv, with their entries.
    if (GLOSSARY_SHELTER_TYPES.has(a.type) || a.type === 'span')
      annotations.push({
        passage: passageOf(a.passage),
        type: a.type,
        start: Number(a.start),
        end: Number(a.end),
        ...(a.content === undefined ? {} : { content: a.content }),
      });
  }
  return { terms, passages, instances, annotations };
}
