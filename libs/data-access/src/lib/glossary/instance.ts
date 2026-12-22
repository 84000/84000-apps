import {
  DataClient,
  GlossaryTermInstance,
  GlossaryTermInstanceDTO,
  GlossaryTermInstancesDTO,
  glossaryTermInstanceFromDTO,
} from '../types';
import {
  DEFAULT_CONTENT_SOURCE,
  relationFor,
  type ContentSource,
} from '../content-source';
import { reconstructedNamesIn } from '../reconstructed';
import { readKeyset } from '../read/paging';
import {
  GLOSSARY_TERM_COLUMNS,
  getWorkGlossaryTermsPage,
  type GlossaryTermIndexRow,
} from './pagination';

const GLOSSARY_INDEX_COLUMNS = `${GLOSSARY_TERM_COLUMNS}, work_uuid`;

type GlossaryTermIndexInstanceRow = GlossaryTermIndexRow & {
  work_uuid: string;
};

const indexRowToDTO = (
  row: GlossaryTermIndexInstanceRow,
  withReconstructed?: boolean,
): GlossaryTermInstanceDTO => ({
  uuid: row.glossary_uuid,
  authority_uuid: row.authority_uuid,
  work_uuid: row.work_uuid,
  definition: row.definition ?? undefined,
  term_number: Number(row.term_number ?? 0),
  names: {
    english: row.english ?? undefined,
    tibetan: row.tibetan ?? undefined,
    sanskrit: row.sanskrit_plain ?? undefined,
    pali: row.pali ?? undefined,
    chinese: row.chinese ?? undefined,
    wylie: row.wylie ?? undefined,
    alternatives: row.alternatives ?? undefined,
    ...(withReconstructed && {
      reconstructedSanskrit: reconstructedNamesIn(row.sanskrit_attested),
    }),
  },
});

const byEnglishName = (a: GlossaryTermInstance, b: GlossaryTermInstance) =>
  (a.names.english || '').localeCompare(b.names.english || '');

/** PostgREST truncates a read at 1000 rows without an error. */
const PUBLISHED_PAGE_ROWS = 1000;

/** Reads a work's published glossary terms a page at a time; [] on error. */
const fetchPublishedTerms = async (client: DataClient, workUuid: string) => {
  const rows: GlossaryTermIndexInstanceRow[] = [];
  for (let from = 0; ; from += PUBLISHED_PAGE_ROWS) {
    const { data, error } = await client
      .from(relationFor('glossaryTerms', 'published'))
      .select(GLOSSARY_INDEX_COLUMNS)
      .eq('work_uuid', workUuid)
      .order('glossary_uuid')
      .range(from, from + PUBLISHED_PAGE_ROWS - 1);
    if (error) {
      console.error(
        `Error fetching published glossary instances for work: ${workUuid} `,
        error,
      );
      return [];
    }
    const page = (data ?? []) as GlossaryTermIndexInstanceRow[];
    rows.push(...page);
    if (page.length < PUBLISHED_PAGE_ROWS) return rows;
  }
};

/** A work's draft term numbers by entry uuid; empty on error. */
const fetchDraftTermNumbers = async (client: DataClient, workUuid: string) => {
  try {
    const rows = await readKeyset<{
      glossary_uuid: string;
      term_number: number;
    }>({
      build: () =>
        client
          .rpc('glossary_terms_for_work', { p_work_uuid: workUuid })
          .select('glossary_uuid, term_number'),
      idColumn: 'glossary_uuid',
      what: 'glossary term numbers',
    });
    return new Map(rows.map((row) => [row.glossary_uuid, row.term_number]));
  } catch (error) {
    console.error(
      `Error fetching glossary term numbers for work: ${workUuid} `,
      error,
    );
    return new Map<string, number>();
  }
};

/**
 * A work's glossary terms, sorted by English name. The published source reads
 * the published snapshot; only the draft source reads the draft glossary
 * tables (through `show_glossary_entries`), which need editor.read. That read
 * numbers nothing, so the numbers come from `glossary_terms_for_work`.
 */
export const getGlossaryInstances = async ({
  client,
  uuid,
  withAttestations = false,
  source = DEFAULT_CONTENT_SOURCE,
}: {
  client: DataClient;
  uuid: string;
  withAttestations?: boolean;
  source?: ContentSource;
}): Promise<GlossaryTermInstance[]> => {
  if (source === 'published') {
    const rows = await fetchPublishedTerms(client, uuid);
    return rows
      .map((row) =>
        glossaryTermInstanceFromDTO(
          indexRowToDTO(
            withAttestations
              ? { ...row, sanskrit_plain: row.sanskrit_attested }
              : row,
          ),
        ),
      )
      .sort(byEnglishName);
  }

  const [{ data, error }, termNumbers] = await Promise.all([
    client.rpc('show_glossary_entries', {
      v_work_uuid: uuid,
      v_with_attestation: withAttestations,
    }),
    fetchDraftTermNumbers(client, uuid),
  ]);
  if (error) {
    console.error(
      `Error fetching glossary instances for work: ${uuid} `,
      error,
    );
    return [];
  }

  const dto = data as GlossaryTermInstancesDTO;
  return dto.glossary_entries
    .map((entry) =>
      glossaryTermInstanceFromDTO({
        ...entry,
        term_number: termNumbers.get(entry.uuid),
      }),
    )
    .sort(byEnglishName);
};

const fetchIndexRow = async (
  client: DataClient,
  uuid: string,
  source: ContentSource,
) => {
  const { data, error } =
    source === 'draft'
      ? await client
          .rpc('glossary_term_by_uuid', { p_glossary_uuid: uuid })
          .maybeSingle()
      : await client
          .from(relationFor('glossaryTerms', source))
          .select(GLOSSARY_INDEX_COLUMNS)
          .eq('glossary_uuid', uuid)
          .limit(1)
          .maybeSingle();
  if (error) {
    console.error(`Error fetching glossary instance: ${uuid} `, error);
    return null;
  }
  return data as GlossaryTermIndexInstanceRow | null;
};

/**
 * A draft entry's term number. `glossary_term_by_uuid` numbers nothing, so it
 * is read from the terms page around the entry.
 */
const fetchDraftTermNumber = async (
  client: DataClient,
  { work_uuid, glossary_uuid }: GlossaryTermIndexInstanceRow,
) => {
  const { nodes } = await getWorkGlossaryTermsPage({
    client,
    workUuid: work_uuid,
    cursor: glossary_uuid,
    direction: 'AROUND',
    limit: 1,
    source: 'draft',
  });
  return nodes.find((node) => node.uuid === glossary_uuid)?.termNumber;
};

export const getGlossaryInstance = async ({
  client,
  uuid,
  withReconstructed,
  source = DEFAULT_CONTENT_SOURCE,
}: {
  client: DataClient;
  uuid: string;
  withReconstructed?: boolean;
  source?: ContentSource;
}) => {
  // 1) Direct lookup of the term (the published snapshot mirrors its shape).
  let row = await fetchIndexRow(client, uuid, source);

  // 2) Draft only: the uuid may be a non-translationMain child that isn't a
  //    term of its own. Resolve its parent via glossary_edges and retry with the
  //    parent uuid. The published source never reads glossary_edges (it needs
  //    editor.read), so a child uuid is not found there.
  if (!row && source === 'draft') {
    const { data: edge, error: edgeError } = await client
      .from('glossary_edges')
      .select('parent_uuid')
      .eq('child_uuid', uuid)
      .limit(1)
      .maybeSingle();
    if (edgeError) {
      console.error(`Error fetching glossary edge: ${uuid} `, edgeError);
    } else if (edge?.parent_uuid) {
      row = await fetchIndexRow(client, edge.parent_uuid, source);
    }
  }

  if (!row) {
    return undefined;
  }

  if (source === 'draft') {
    row.term_number = (await fetchDraftTermNumber(client, row)) ?? 0;
  }

  return glossaryTermInstanceFromDTO(indexRowToDTO(row, withReconstructed));
};
