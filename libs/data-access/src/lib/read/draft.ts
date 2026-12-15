/**
 * A work's draft passages and annotations, read through the caller's client so RLS
 * decides what is returned.
 */

import { relationFor } from '../content-source';
import type { DataClient } from '../types';
import { readByIn, readKeyset } from './paging';
import type { PublishedAnnotation, PublishedPassage } from './rows';

/** A work's draft passages, in reading order (sort, then uuid; unsorted last). */
export const readDraftPassages = (
  client: DataClient,
  workUuid: string,
): Promise<PublishedPassage[]> =>
  readKeyset<PublishedPassage & Record<string, unknown>>({
    build: () =>
      client
        .from(relationFor('passages', 'draft'))
        .select('uuid, work_uuid, content, label, sort, parent, type, toh')
        .eq('work_uuid', workUuid),
    sortColumn: 'sort',
    idColumn: 'uuid',
    nullableSort: true,
    what: 'passages',
  });

/**
 * The draft annotations of `passageUuids`, unfiltered unless `types` narrows them:
 * `deprecated-*` and `comment` included, as an editor sees them.
 */
export const readDraftAnnotations = async (
  client: DataClient,
  workUuid: string,
  passageUuids: readonly string[],
  types?: readonly string[],
): Promise<PublishedAnnotation[]> => {
  const rows = await readByIn<PublishedAnnotation & Record<string, unknown>>({
    client,
    table: relationFor('passageAnnotations', 'draft'),
    columns: 'uuid, passage_uuid, type, start, end, content, toh',
    column: 'passage_uuid',
    values: passageUuids,
    idColumn: 'uuid',
    what: 'annotations',
    ...(types ? { filter: (query) => query.in('type', [...types]) } : {}),
  });
  return rows.map((a) => ({ ...a, work_uuid: workUuid }));
};
