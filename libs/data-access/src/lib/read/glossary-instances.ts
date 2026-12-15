import { getGlossaryEntries } from '../glossary/entry/read';
import type {
  GlossaryInstanceAnnotation,
  GlossaryInstanceInput,
  GlossaryInstancePassage,
  GlossaryInstanceTerm,
} from '../glossary/instances/find';
import type { DataClient } from '../types';
import { makeAnchors } from './anchors';
import { readDraftAnnotations, readDraftPassages } from './draft';
import { readDraftGlossary } from './glossary';
import { chunk } from './paging';
import type { PublishedAnnotation } from './rows';

/** Annotations whose text is not glossed: cited titles and mantras. */
const SHELTER_TYPES = new Set(['inline-title', 'mantra']);

/** Entries per `getGlossaryEntries` call. */
const ENTRY_BATCH = 500;

const citedUuid = (content: unknown): string | undefined => {
  if (!Array.isArray(content)) return undefined;
  for (const item of content) {
    if (item && typeof item === 'object' && 'uuid' in item) {
      return String((item as { uuid: unknown }).uuid);
    }
  }
  return undefined;
};

const isForeign = (content: unknown): boolean =>
  Array.isArray(content) &&
  content.some(
    (c) =>
      !!c &&
      typeof c === 'object' &&
      (c as Record<string, unknown>)['text-style'] === 'foreign',
  );

const byPosition = (a: PublishedAnnotation, b: PublishedAnnotation) =>
  a.start - b.start || a.end - b.end || a.uuid.localeCompare(b.uuid);

/**
 * What `findGlossaryInstances` takes for a work's draft, read through the
 * caller's client: the same terms, passages and annotations a draft snapshot
 * gives eft, anchors included. Holds no rejections. Returns null when a read
 * fails.
 */
export const readGlossaryInstanceInputs = async (
  client: DataClient,
  workUuid: string,
): Promise<GlossaryInstanceInput | null> => {
  try {
    const passages = await readDraftPassages(client, workUuid);
    const passageUuids = passages.map((p) => p.uuid);
    const [annotations, glossary] = await Promise.all([
      readDraftAnnotations(client, workUuid, passageUuids, [
        'glossary-instance',
        ...SHELTER_TYPES,
        'span',
      ]),
      readDraftGlossary({ client, workUuid }),
    ]);

    const glossMode = new Map<string, string>();
    for (const batch of chunk(
      glossary.terms.map((t) => t.glossary_uuid),
      ENTRY_BATCH,
    )) {
      const entries = await getGlossaryEntries({
        client,
        workUuid,
        uuids: batch,
      });
      if (!entries) return null;
      for (const e of entries) glossMode.set(e.uuid, e.glossMode);
    }

    const gAnchor = makeAnchors(
      glossary.terms.map((t) => t.glossary_uuid),
      'g',
    );
    const pAnchor = makeAnchors(passageUuids, 'p');
    const terms: GlossaryInstanceTerm[] = glossary.terms.map((t) => ({
      uuid: t.glossary_uuid,
      anchor: gAnchor.get(t.glossary_uuid) ?? t.glossary_uuid,
      ...(t.english === null ? {} : { english: t.english }),
      ...(t.alternatives === null ? {} : { alternatives: t.alternatives }),
      ...(glossMode.has(t.glossary_uuid)
        ? { glossMode: glossMode.get(t.glossary_uuid) }
        : {}),
    }));
    const termUuids = new Set(terms.map((t) => t.uuid));

    // A snapshot writes a missing label or type as an empty cell.
    const passageRows: GlossaryInstancePassage[] = passages.map((p) => ({
      uuid: p.uuid,
      anchor: pAnchor.get(p.uuid) ?? p.uuid,
      label: p.label ?? '',
      type: p.type ?? '',
      content: p.content ?? '',
    }));

    const byPassage = new Map<string, PublishedAnnotation[]>();
    for (const a of annotations) {
      byPassage.set(a.passage_uuid, [
        ...(byPassage.get(a.passage_uuid) ?? []),
        a,
      ]);
    }
    const instances: GlossaryInstanceAnnotation[] = [];
    const others: GlossaryInstanceAnnotation[] = [];
    for (const p of passages) {
      for (const a of [...(byPassage.get(p.uuid) ?? [])].sort(byPosition)) {
        const span = { passage: p.uuid, start: a.start, end: a.end };
        if (a.type === 'glossary-instance') {
          const cited = citedUuid(a.content) ?? '';
          const term = glossary.termOf.get(cited) ?? cited;
          instances.push({
            ...span,
            type: a.type,
            glossary: termUuids.has(term) ? term : '',
          });
        } else if (SHELTER_TYPES.has(a.type)) {
          others.push({ ...span, type: a.type });
        } else if (a.type === 'span' && isForeign(a.content)) {
          others.push({ ...span, type: 'span' });
        }
      }
    }

    return {
      terms,
      passages: passageRows,
      annotations: [...instances, ...others],
    };
  } catch (error) {
    console.error('readGlossaryInstanceInputs', error);
    return null;
  }
};
