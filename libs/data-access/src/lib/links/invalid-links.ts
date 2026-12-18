import { compareToh, isUuid } from '@eightyfourthousand/lib-utils';
import type { DataClient } from '../types';
import {
  PAGE_SIZE,
  existingUuids,
  readLinkPassages,
  readLinkWorks,
  readRowsIn,
  workRef,
  type LinkWorkRef,
} from './reads';

/** The annotation types whose targets are checked. */
export const CHECKED_LINK_TYPES = ['mention', 'deprecated-internal-link'];

/** Why a link counts as invalid. */
export type InvalidLinkReason =
  /** The link was saved as pointing at nothing (`linkStatus: not-found`). */
  | 'marked-not-found'
  /** The link names no target. */
  | 'no-target'
  /** The target it names does not exist. */
  | 'missing-target'
  /** Its href is not a form that can be checked. */
  | 'unrecognized-href';

/** A link in a draft passage whose target does not exist. */
export type InvalidLink = {
  annotationUuid: string;
  annotationType: string;
  /** The work the passage belongs to; null when it cannot be read. */
  work: LinkWorkRef | null;
  passageUuid: string;
  passageLabel: string | null;
  /** The text the link shows, when it stores one. */
  linkText: string | null;
  target: {
    /** `work`, `passage`, `folio`, `glossary`, `bibliography`, or null. */
    linkType: string | null;
    uuid: string | null;
    toh: string | null;
    href: string | null;
  };
  reason: InvalidLinkReason;
};

/** The invalid links and how many links were checked to find them. */
export type InvalidLinksReport = { links: InvalidLink[]; checked: number };

type AnnotationRow = {
  uuid: string;
  passage_uuid: string;
  type: string;
  start: number;
  end: number;
  content: unknown;
};

/** One link's stored attributes, folded from its content items. */
type LinkFields = {
  uuid?: string;
  type?: string;
  status?: string;
  text?: string;
  toh?: string;
  href?: string;
};

type ParsedLink = { row: AnnotationRow; fields: LinkFields };

/** The table and column a target of each link type is found by. */
const TARGET_TABLES: Record<string, { table: string; column: string }> = {
  work: { table: 'works', column: 'uuid' },
  passage: { table: 'passages', column: 'uuid' },
  folio: { table: 'temp_tibetan_works_folios', column: 'folio_uuid' },
  bibliography: { table: 'bibliographies', column: 'uuid' },
  glossary: { table: 'glossaries', column: 'uuid' },
};

/** `/source/<toh>/folio/<n>`: the nth folio side catalogued under a Toh. */
const SOURCE_FOLIO_HREF = /^\/source\/(toh[^/?#]+)\/folio\/(\d+)\/?$/i;
/** `/translation/<toh>…`: a work, by Toh. */
const TRANSLATION_HREF = /^\/translation\/(toh[^/?#]+)(?:[/?#].*)?$/i;

const asString = (value: unknown): string | undefined =>
  typeof value === 'string' && value ? value : undefined;

const fieldsOf = (content: unknown): LinkFields => {
  const fields: LinkFields = {};
  if (!Array.isArray(content)) return fields;
  for (const item of content) {
    if (!item || typeof item !== 'object') continue;
    const entry = item as Record<string, unknown>;
    fields.uuid ??= asString(entry.uuid);
    fields.type ??= asString(entry.type);
    fields.status ??= asString(entry['link-type']);
    fields.text ??= asString(entry.text) ?? asString(entry['link-text']);
    fields.toh ??= asString(entry.toh);
    fields.href ??= asString(entry.href);
  }
  return fields;
};

/** Every mention and deprecated internal link in the draft, by uuid. */
const readLinks = async (client: DataClient): Promise<ParsedLink[] | null> => {
  const links: ParsedLink[] = [];
  let after: string | null = null;

  // Keyset on the primary key: `type` has no index, so an offset would rescan
  // every earlier page.
  for (;;) {
    let query = client
      .from('passage_annotations')
      .select('uuid, passage_uuid, type, start, end, content')
      .in('type', CHECKED_LINK_TYPES);
    if (after) query = query.gt('uuid', after);

    const { data, error } = await query
      .order('uuid', { ascending: true })
      .limit(PAGE_SIZE);

    if (error) {
      console.error('Error reading link annotations:', error);
      return null;
    }

    const page = (data ?? []) as AnnotationRow[];
    for (const row of page) links.push({ row, fields: fieldsOf(row.content) });
    if (page.length < PAGE_SIZE) return links;
    after = page[page.length - 1].uuid;
  }
};

/** How many folio sides each Toh has. Null when a read fails. */
const countFolioSides = async (
  client: DataClient,
  tohs: string[],
): Promise<Map<string, number> | null> => {
  const counts = new Map<string, number>();
  for (const toh of tohs) {
    const { count, error } = await client
      .from('temp_tibetan_works_folios')
      .select('uuid', { count: 'exact', head: true })
      .eq('toh', toh);
    if (error || count === null) {
      console.error('Error counting folios:', error);
      return null;
    }
    counts.set(toh, count);
  }
  return counts;
};

/** The link's target, and what must exist for it to resolve. */
type Check =
  | { kind: 'invalid'; reason: InvalidLinkReason }
  | { kind: 'uuid'; uuid: string; tables: string[] }
  | { kind: 'toh'; toh: string }
  | { kind: 'folio-side'; toh: string; side: number };

const checkFor = ({ fields }: ParsedLink): Check => {
  if (fields.status === 'not-found') {
    return { kind: 'invalid', reason: 'marked-not-found' };
  }
  const uuid = fields.uuid?.toLowerCase();
  if (uuid) {
    if (!isUuid(uuid)) return { kind: 'invalid', reason: 'missing-target' };
    const tables = fields.type
      ? fields.type in TARGET_TABLES
        ? [fields.type]
        : []
      : Object.keys(TARGET_TABLES);
    if (tables.length === 0) return { kind: 'invalid', reason: 'no-target' };
    return { kind: 'uuid', uuid, tables };
  }
  if (fields.href) {
    const folio = SOURCE_FOLIO_HREF.exec(fields.href);
    if (folio) {
      return {
        kind: 'folio-side',
        toh: folio[1].toLowerCase(),
        side: Number(folio[2]),
      };
    }
    const work = TRANSLATION_HREF.exec(fields.href);
    if (work) return { kind: 'toh', toh: work[1].toLowerCase() };
    return { kind: 'invalid', reason: 'unrecognized-href' };
  }
  return { kind: 'invalid', reason: 'no-target' };
};

/** Whether a checked link's target was found. */
const resolves = (
  check: Exclude<Check, { kind: 'invalid' }>,
  found: Map<string, Set<string>>,
  knownTohs: Set<string>,
  sides: Map<string, number>,
): boolean => {
  switch (check.kind) {
    case 'uuid':
      return check.tables.some((type) => found.get(type)?.has(check.uuid));
    case 'toh':
      return knownTohs.has(check.toh);
    case 'folio-side':
      return check.side >= 1 && check.side <= (sides.get(check.toh) ?? 0);
  }
};

/**
 * Every mention and deprecated internal link in the draft whose target does
 * not exist, sorted by work Toh and passage order. A mention whose type is
 * unknown counts when no work, passage, folio, glossary or bibliography entry
 * has its uuid. Null when a read fails.
 */
export const getInvalidLinks = async ({
  client,
}: {
  client: DataClient;
}): Promise<InvalidLinksReport | null> => {
  const links = await readLinks(client);
  if (!links) return null;

  const checks = links.map((link) => ({ link, check: checkFor(link) }));

  const wanted = new Map<string, string[]>();
  const tohs = new Set<string>();
  const sideTohs = new Set<string>();
  for (const { check } of checks) {
    if (check.kind === 'uuid') {
      for (const table of check.tables) {
        const list = wanted.get(table) ?? [];
        list.push(check.uuid);
        wanted.set(table, list);
      }
    } else if (check.kind === 'toh') tohs.add(check.toh);
    else if (check.kind === 'folio-side') sideTohs.add(check.toh);
  }

  const found = new Map<string, Set<string>>();
  for (const [type, uuids] of wanted) {
    const { table, column } = TARGET_TABLES[type];
    const existing = await existingUuids(client, table, column, uuids);
    if (!existing) return null;
    found.set(type, existing);
  }

  const tohRows = await readRowsIn<{ uuid: string; toh_clean: string }>({
    client,
    table: 'work_toh',
    columns: 'uuid, toh_clean',
    column: 'toh_clean',
    values: [...tohs],
    orderBy: 'uuid',
  });
  if (!tohRows) return null;
  const knownTohs = new Set(tohRows.map((row) => row.toh_clean));

  const sides = await countFolioSides(client, [...sideTohs]);
  if (!sides) return null;

  const invalid = checks.flatMap(({ link, check }) => {
    if (check.kind === 'invalid') return [{ link, reason: check.reason }];
    return resolves(check, found, knownTohs, sides)
      ? []
      : [{ link, reason: 'missing-target' as const }];
  });

  const passages = await readLinkPassages(
    client,
    invalid.map(({ link }) => link.row.passage_uuid),
  );
  if (!passages) return null;
  const works = await readLinkWorks(
    client,
    [...passages.values()].map((passage) => passage.workUuid),
  );
  if (!works) return null;

  const rows = invalid.map(({ link: { row, fields }, reason }) => {
    const passage = passages.get(row.passage_uuid);
    const anchored = passage?.content.slice(row.start, row.end) ?? '';
    const link: InvalidLink = {
      annotationUuid: row.uuid,
      annotationType: row.type,
      work: passage ? workRef(works.get(passage.workUuid)) : null,
      passageUuid: row.passage_uuid,
      passageLabel: passage?.label ?? null,
      linkText: fields.text ?? (anchored || null),
      target: {
        linkType: fields.type ?? null,
        uuid: fields.uuid ?? null,
        toh: fields.toh ?? null,
        href: fields.href ?? null,
      },
      reason,
    };
    return { link, sort: passage?.sort ?? Number.MAX_SAFE_INTEGER };
  });

  rows.sort(
    (a, b) =>
      compareToh(a.link.work?.toh ?? '', b.link.work?.toh ?? '') ||
      (a.link.work?.uuid ?? '').localeCompare(b.link.work?.uuid ?? '') ||
      a.sort - b.sort ||
      a.link.annotationUuid.localeCompare(b.link.annotationUuid),
  );

  return { links: rows.map(({ link }) => link), checked: links.length };
};
