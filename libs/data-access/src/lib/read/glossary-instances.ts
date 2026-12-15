import {
  GLOSSARY_INSTANCE_ANNOTATION_TYPES,
  type GlossaryInstanceAnnotation,
  type GlossaryInstanceInput,
  type GlossaryInstancePassage,
  type GlossaryInstanceTerm,
} from '../glossary/instances/find';
import type { DataClient } from '../types';
import { makeAnchors } from './anchors';
import { readDraftAnnotations, readDraftPassages } from './draft';
import { readDraftEntries } from './entries';
import { readDraftGlossary } from './glossary';
import type { PublishedAnnotation } from './rows';

const citedUuid = (content: unknown): string | undefined => {
  if (!Array.isArray(content)) return undefined;
  for (const item of content) {
    if (item && typeof item === 'object' && 'uuid' in item) {
      return String((item as { uuid: unknown }).uuid);
    }
  }
  return undefined;
};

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
      readDraftAnnotations(
        client,
        workUuid,
        passageUuids,
        GLOSSARY_INSTANCE_ANNOTATION_TYPES,
      ),
      readDraftGlossary({ client, workUuid }),
    ]);

    const entries = await readDraftEntries(
      client,
      workUuid,
      glossary.terms.map((t) => t.glossary_uuid),
    );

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
      glossMode: entries.get(t.glossary_uuid)?.glossMode,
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
    // Shelters and spans; matching decides which spans are foreign.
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
        } else if (a.type === 'span') {
          others.push({ ...span, type: a.type, content: a.content });
        } else {
          others.push({ ...span, type: a.type });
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
