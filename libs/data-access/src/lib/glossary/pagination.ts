import { DataClient, Passage, PassageDTO, passageFromDTO } from '../types';
import {
  DEFAULT_CONTENT_SOURCE,
  relationFor,
  rpcFor,
  type ContentSource,
} from '../content-source';
import { reconstructedNamesIn } from '../reconstructed';

type ApiPaginationDirection = 'FORWARD' | 'BACKWARD' | 'AROUND';

export type GlossaryTermNode = {
  uuid: string;
  authority: string;
  definition: string | null;
  termNumber: number;
  names: {
    english: string | null;
    tibetan: string | null;
    sanskrit: string | null;
    pali: string | null;
    chinese: string | null;
    wylie: string | null;
    alternatives: string | null;
    /** The names in `sanskrit` that are reconstructed, when asked for. */
    reconstructedSanskrit?: string[];
  };
};

/** What a term carries for its Sanskrit names. */
type NameOptions = {
  /** `sanskrit` with each name's attestation label. */
  withAttestations: boolean;
  /** `reconstructedSanskrit` beside it. */
  withReconstructed?: boolean;
};

export type GlossaryTermIndexRow = {
  glossary_uuid: string;
  authority_uuid: string;
  term_number: number | string;
  definition: string | null;
  english: string | null;
  wylie: string | null;
  tibetan: string | null;
  sanskrit_plain: string | null;
  sanskrit_attested: string | null;
  chinese: string | null;
  pali: string | null;
  alternatives: string | null;
};

type GlossaryPageInfo = {
  nextCursor: string | null;
  prevCursor: string | null;
  hasMoreAfter: boolean;
  hasMoreBefore: boolean;
};

export type GlossaryTermConnection = {
  nodes: GlossaryTermNode[];
  pageInfo: GlossaryPageInfo;
  totalCount: number;
};

export type GlossaryPassagesPage = {
  items: Passage[];
  nextCursor: string | null;
  hasMore: boolean;
};

const DEFAULT_GLOSSARY_LIMIT = 50;
const MAX_GLOSSARY_LIMIT = 200;
const DEFAULT_GLOSSARY_PASSAGES_LIMIT = 10;

function buildGlossaryTermConnection(
  nodes: GlossaryTermNode[],
  nextCursor: string | null,
  prevCursor: string | null,
  hasMoreAfter: boolean,
  hasMoreBefore: boolean,
  totalCount: number,
): GlossaryTermConnection {
  return {
    nodes,
    pageInfo: {
      nextCursor,
      prevCursor,
      hasMoreAfter,
      hasMoreBefore,
    },
    totalCount,
  };
}

function parseOffsetCursor(after?: string) {
  if (!after) return 0;

  const parsed = Number.parseInt(after, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

function parseCount(value: number | string | null | undefined) {
  if (typeof value === 'number') return value;

  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function rowToGlossaryTermNode(
  row: Pick<
    GlossaryTermIndexRow,
    | 'glossary_uuid'
    | 'authority_uuid'
    | 'definition'
    | 'term_number'
    | 'english'
    | 'wylie'
    | 'tibetan'
    | 'sanskrit_plain'
    | 'sanskrit_attested'
    | 'chinese'
    | 'pali'
    | 'alternatives'
  > &
    NameOptions,
): GlossaryTermNode {
  return {
    uuid: row.glossary_uuid,
    authority: row.authority_uuid,
    definition: row.definition,
    termNumber: parseCount(row.term_number),
    names: {
      english: row.english,
      alternatives: row.alternatives,
      wylie: row.wylie,
      tibetan: row.tibetan,
      sanskrit: row.withAttestations
        ? row.sanskrit_attested
        : row.sanskrit_plain,
      chinese: row.chinese,
      pali: row.pali,
      ...(row.withReconstructed && {
        reconstructedSanskrit: reconstructedNamesIn(row.sanskrit_attested),
      }),
    },
  };
}

const clampGlossaryLimit = (limit: number) =>
  Math.min(Math.max(limit, 1), MAX_GLOSSARY_LIMIT);

const emptyConnection = (totalCount: number) =>
  buildGlossaryTermConnection([], null, null, false, false, totalCount);

/** A forward or backward page: rows in ascending term order. */
function pageConnection(
  rows: GlossaryTermIndexRow[],
  totalCount: number,
  options: NameOptions,
): GlossaryTermConnection {
  if (rows.length === 0) {
    return emptyConnection(totalCount);
  }

  const nodes = rows.map((row) =>
    rowToGlossaryTermNode({ ...row, ...options }),
  );
  const firstRow = rows[0];
  const lastRow = rows[rows.length - 1];
  const hasMoreBefore = parseCount(firstRow.term_number) > 1;
  const hasMoreAfter = parseCount(lastRow.term_number) < totalCount;

  return buildGlossaryTermConnection(
    nodes,
    hasMoreAfter ? lastRow.glossary_uuid : null,
    hasMoreBefore ? firstRow.glossary_uuid : null,
    hasMoreAfter,
    hasMoreBefore,
    totalCount,
  );
}

/** The window of `limit` terms centred on `cursorTermNumber`, kept inside the work. */
function aroundWindow(
  cursorTermNumber: number,
  limit: number,
  totalCount: number,
) {
  let startTerm = Math.max(1, cursorTermNumber - Math.floor(limit / 2));
  let endTerm = startTerm + limit - 1;

  if (endTerm > totalCount) {
    endTerm = totalCount;
    startTerm = Math.max(1, endTerm - limit + 1);
  }

  return { startTerm, endTerm };
}

function aroundConnection(
  rows: GlossaryTermIndexRow[],
  { startTerm, endTerm }: { startTerm: number; endTerm: number },
  totalCount: number,
  options: NameOptions,
): GlossaryTermConnection {
  const nodes = rows.map((row) =>
    rowToGlossaryTermNode({ ...row, ...options }),
  );
  const hasMoreBefore = startTerm > 1;
  const hasMoreAfter = endTerm < totalCount;
  const firstRow = rows[0];
  const lastRow = rows[rows.length - 1];

  return buildGlossaryTermConnection(
    nodes,
    hasMoreAfter && lastRow ? lastRow.glossary_uuid : null,
    hasMoreBefore && firstRow ? firstRow.glossary_uuid : null,
    hasMoreAfter,
    hasMoreBefore,
    totalCount,
  );
}

type GlossaryTermsPageResult = {
  total_count: number | string | null;
  cursor_term_number: number | string | null;
  terms: GlossaryTermIndexRow[] | null;
};

/**
 * One page of a work's draft terms from `glossary_terms_page`, which numbers the
 * terms live. Null on error.
 */
const fetchDraftTermsPage = async ({
  client,
  workUuid,
  cursor,
  direction,
  limit,
}: {
  client: DataClient;
  workUuid: string;
  cursor: string | null;
  direction: ApiPaginationDirection;
  limit: number;
}) => {
  const { data, error } = await client.rpc('glossary_terms_page', {
    p_work_uuid: workUuid,
    p_cursor: cursor,
    p_direction: direction,
    p_limit: limit,
  });

  if (error) {
    console.error('Error fetching glossary terms page:', error);
    return null;
  }

  const page = data as GlossaryTermsPageResult | null;
  const cursorTermNumber = page?.cursor_term_number;
  return {
    totalCount: parseCount(page?.total_count),
    cursorTermNumber:
      cursorTermNumber === null || cursorTermNumber === undefined
        ? null
        : parseCount(cursorTermNumber),
    rows: page?.terms ?? [],
  };
};

/**
 * A page of citing passages for each of several glossary terms, keyed by term.
 *
 * Batched deliberately. A glossary page shows 50 terms and caps each list at ten
 * rows, but resolving one term at a time from the client cannot be done in one
 * request: the page orders by `passages.sort` while the filter lives on the
 * annotations, and bridging them means collecting the citing uuids, which trips
 * PostgREST's 1000-row read cap and ~16KB URL cap at once. That cost about 76
 * requests per term — 3,827 in three minutes against production, 38 of them
 * 500s, from connection-pool saturation rather than any single slow statement.
 *
 * `rpcFor('glossaryTermPassages')` does the join, ordering and slicing in the
 * database for the whole page of terms in one call. See the migration for why it
 * is LATERAL per term rather than one set-based join.
 *
 * Terms with no citing passages are absent from the returned map rather than
 * present and empty, so callers should treat a miss as an empty page.
 */
export const getGlossaryTermPassagesPages = async ({
  client,
  uuids,
  first,
  after,
  source = DEFAULT_CONTENT_SOURCE,
}: {
  client: DataClient;
  uuids: readonly string[];
  first?: number;
  after?: string;
  source?: ContentSource;
}): Promise<Map<string, GlossaryPassagesPage>> => {
  const pages = new Map<string, GlossaryPassagesPage>();

  // `JSON.stringify` drops undefined, so a falsy uuid would reach the function
  // as a null element and match nothing useful. Drop them here instead, and say
  // so: a missing uuid means a caller passed a parent without one.
  const termUuids = uuids.filter(Boolean);
  if (termUuids.length !== uuids.length) {
    console.error(
      'getGlossaryTermPassagesPages called with one or more empty term uuids; they were skipped',
    );
  }
  if (termUuids.length === 0) {
    return pages;
  }

  const limit = Math.max(first ?? DEFAULT_GLOSSARY_PASSAGES_LIMIT, 1);
  const offset = parseOffsetCursor(after);

  const { data, error } = await client.rpc(
    rpcFor('glossaryTermPassages', source),
    {
      p_term_uuids: termUuids,
      // One past the page, so a full slice tells us another page exists.
      p_limit: limit + 1,
      p_offset: offset,
    },
  );

  if (error) {
    console.error('Error fetching glossary passages:', error);
    return pages;
  }

  // Rows arrive grouped by term but flat; the function preserves per-term sort
  // order within each group, so appending in receipt order preserves it too.
  const rowsByTerm = new Map<string, PassageDTO[]>();
  for (const row of (data ?? []) as (PassageDTO & { term_uuid: string })[]) {
    const { term_uuid: termUuid, ...passage } = row;
    const existing = rowsByTerm.get(termUuid);
    if (existing) {
      existing.push(passage as PassageDTO);
    } else {
      rowsByTerm.set(termUuid, [passage as PassageDTO]);
    }
  }

  for (const [termUuid, rows] of rowsByTerm) {
    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    pages.set(termUuid, {
      items: page.map((passage) => passageFromDTO(passage)),
      nextCursor: hasMore ? String(offset + limit) : null,
      hasMore,
    });
  }

  return pages;
};

/** Single-term convenience over {@link getGlossaryTermPassagesPages}. Prefer the
 * batched form from a resolver, where a loader can coalesce the whole page. */
export const getGlossaryTermPassagesPage = async ({
  client,
  uuid,
  first,
  after,
  source = DEFAULT_CONTENT_SOURCE,
}: {
  client: DataClient;
  uuid: string;
  first?: number;
  after?: string;
  source?: ContentSource;
}): Promise<GlossaryPassagesPage> => {
  const pages = await getGlossaryTermPassagesPages({
    client,
    uuids: [uuid],
    first,
    after,
    source,
  });

  return pages.get(uuid) ?? { items: [], nextCursor: null, hasMore: false };
};

export const getWorkGlossaryTermsPage = async ({
  client,
  workUuid,
  limit = DEFAULT_GLOSSARY_LIMIT,
  cursor,
  direction = 'FORWARD',
  withAttestations = false,
  withReconstructed,
  source = DEFAULT_CONTENT_SOURCE,
}: {
  client: DataClient;
  workUuid: string;
  limit?: number;
  cursor?: string | null;
  direction?: ApiPaginationDirection;
  withAttestations?: boolean;
  withReconstructed?: boolean;
  source?: ContentSource;
}): Promise<GlossaryTermConnection> => {
  const names = { withAttestations, withReconstructed };
  const clampedLimit = clampGlossaryLimit(limit);

  if (direction === 'AROUND') {
    return getWorkGlossaryTermsAround({
      client,
      workUuid,
      limit: clampedLimit,
      cursor,
      ...names,
      source,
    });
  }

  if (source === 'draft') {
    const page = await fetchDraftTermsPage({
      client,
      workUuid,
      cursor: cursor ?? null,
      direction,
      limit: clampedLimit,
    });
    if (!page) {
      return emptyConnection(0);
    }
    if (cursor && page.cursorTermNumber === null) {
      return emptyConnection(page.totalCount);
    }
    return pageConnection(page.rows, page.totalCount, names);
  }

  const relation = relationFor('glossaryTerms', source);
  const [
    { count, error: countError },
    { data: cursorRows, error: cursorError },
  ] = await Promise.all([
    client
      .from(relation)
      .select('glossary_uuid', { count: 'exact', head: true })
      .eq('work_uuid', workUuid),
    cursor
      ? client
          .from(relation)
          .select('glossary_uuid, term_number')
          .eq('work_uuid', workUuid)
          .eq('glossary_uuid', cursor)
          .limit(1)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (countError) {
    console.error('Error counting glossary terms:', countError);
    return buildGlossaryTermConnection([], null, null, false, false, 0);
  }

  if (cursorError) {
    console.error('Error fetching glossary cursor term:', cursorError);
    return buildGlossaryTermConnection([], null, null, false, false, 0);
  }

  const totalCount = count ?? 0;
  if (totalCount === 0) {
    return buildGlossaryTermConnection([], null, null, false, false, 0);
  }

  const cursorRow = cursor
    ? ((cursorRows ?? [])[0] as
        | { glossary_uuid: string; term_number: number | string }
        | undefined)
    : undefined;

  if (cursor && !cursorRow) {
    return buildGlossaryTermConnection(
      [],
      null,
      null,
      false,
      false,
      totalCount,
    );
  }

  const cursorTermNumber =
    cursorRow !== undefined ? parseCount(cursorRow.term_number) : null;
  let query = client
    .from(relation)
    .select(
      `glossary_uuid,
       authority_uuid,
       term_number,
       definition,
       english,
       wylie,
       tibetan,
       sanskrit_plain,
       sanskrit_attested,
       chinese,
       pali,
       alternatives`,
    )
    .eq('work_uuid', workUuid);

  if (cursorTermNumber !== null) {
    query =
      direction === 'FORWARD'
        ? query.gt('term_number', cursorTermNumber)
        : query.lt('term_number', cursorTermNumber);
  }

  const ascending = direction === 'FORWARD';
  const { data, error } = await query
    .order('term_number', { ascending })
    .limit(clampedLimit);

  if (error) {
    console.error('Error fetching paginated glossary terms:', error);
    return buildGlossaryTermConnection(
      [],
      null,
      null,
      false,
      false,
      totalCount,
    );
  }

  const pageRows = (data ?? []) as GlossaryTermIndexRow[];
  const rows = ascending ? pageRows : [...pageRows].reverse();
  return pageConnection(rows, totalCount, names);
};

export const getWorkGlossaryTermsAround = async ({
  client,
  workUuid,
  limit,
  cursor,
  withAttestations,
  withReconstructed,
  source = DEFAULT_CONTENT_SOURCE,
}: {
  client: DataClient;
  workUuid: string;
  limit: number;
  cursor?: string | null;
  withAttestations: boolean;
  withReconstructed?: boolean;
  source?: ContentSource;
}): Promise<GlossaryTermConnection> => {
  const names = { withAttestations, withReconstructed };
  if (!cursor) {
    return getWorkGlossaryTermsPage({
      client,
      workUuid,
      limit,
      cursor: null,
      direction: 'FORWARD',
      ...names,
      source,
    });
  }

  if (source === 'draft') {
    const clampedLimit = clampGlossaryLimit(limit);
    const page = await fetchDraftTermsPage({
      client,
      workUuid,
      cursor,
      direction: 'AROUND',
      limit: clampedLimit,
    });
    if (!page) {
      return emptyConnection(0);
    }
    if (page.cursorTermNumber === null) {
      return getWorkGlossaryTermsPage({
        client,
        workUuid,
        limit: clampedLimit,
        cursor: null,
        direction: 'FORWARD',
        ...names,
        source,
      });
    }
    return aroundConnection(
      page.rows,
      aroundWindow(page.cursorTermNumber, clampedLimit, page.totalCount),
      page.totalCount,
      names,
    );
  }

  const relation = relationFor('glossaryTerms', source);
  const [
    { count, error: countError },
    { data: cursorRows, error: cursorError },
  ] = await Promise.all([
    client
      .from(relation)
      .select('glossary_uuid', { count: 'exact', head: true })
      .eq('work_uuid', workUuid),
    client
      .from(relation)
      .select('glossary_uuid, term_number')
      .eq('work_uuid', workUuid)
      .eq('glossary_uuid', cursor)
      .limit(1),
  ]);

  if (countError) {
    console.error('Error counting glossary terms:', countError);
    return buildGlossaryTermConnection([], null, null, false, false, 0);
  }

  if (cursorError) {
    console.error('Error fetching glossary cursor term:', cursorError);
    return getWorkGlossaryTermsPage({
      client,
      workUuid,
      limit,
      cursor: null,
      direction: 'FORWARD',
      ...names,
    });
  }

  const totalCount = count ?? 0;
  const cursorRow = (cursorRows ?? [])[0] as
    | { glossary_uuid: string; term_number: number | string }
    | undefined;

  if (!cursorRow) {
    return getWorkGlossaryTermsPage({
      client,
      workUuid,
      limit,
      cursor: null,
      direction: 'FORWARD',
      ...names,
    });
  }

  const { startTerm, endTerm } = aroundWindow(
    parseCount(cursorRow.term_number),
    limit,
    totalCount,
  );

  const { data, error } = await client
    .from(relation)
    .select(
      `glossary_uuid,
       authority_uuid,
       term_number,
       definition,
       english,
       wylie,
       tibetan,
       sanskrit_plain,
       sanskrit_attested,
       chinese,
       pali`,
    )
    .eq('work_uuid', workUuid)
    .gte('term_number', startTerm)
    .lte('term_number', endTerm)
    .order('term_number', { ascending: true });

  if (error) {
    console.error('Error fetching glossary terms around cursor:', error);
    return buildGlossaryTermConnection(
      [],
      null,
      null,
      false,
      false,
      totalCount,
    );
  }

  return aroundConnection(
    (data ?? []) as GlossaryTermIndexRow[],
    { startTerm, endTerm },
    totalCount,
    names,
  );
};
