import { isUuid } from '@eightyfourthousand/lib-utils';
import type { InvalidLinkReason } from './invalid-links';

/** A link annotation as read from the draft. */
export type AnnotationRow = {
  uuid: string;
  passage_uuid: string;
  type: string;
  start: number;
  end: number;
  content: unknown;
};

/** One link's stored attributes, folded from its content items. */
export type LinkFields = {
  uuid?: string;
  type?: string;
  status?: string;
  text?: string;
  toh?: string;
  href?: string;
};

/** The table and column a target of each link type is found by. */
export const TARGET_TABLES: Record<string, { table: string; column: string }> =
  {
    work: { table: 'works', column: 'uuid' },
    passage: { table: 'passages', column: 'uuid' },
    folio: { table: 'temp_tibetan_works_folios', column: 'folio_uuid' },
    bibliography: { table: 'bibliographies', column: 'uuid' },
    glossary: { table: 'glossaries', column: 'uuid' },
  };

/** `/source/<toh>/folio/<n>`: the nth folio side catalogued under a Toh. */
const SOURCE_FOLIO_HREF = /^\/source\/(toh[^/?#]+)\/folio\/(\d+)\/?$/i;
/** `/translation/<toh>[.html]…`: a work, by Toh. */
const TRANSLATION_HREF =
  /^\/translation\/(toh[^/?#.]+)(?:\.html)?(?:[/?#].*)?$/i;

const asString = (value: unknown): string | undefined =>
  typeof value === 'string' && value ? value : undefined;

/** A link's attributes, wherever in its content items they are stored. */
export const fieldsOf = (content: unknown): LinkFields => {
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

/** The link's target, and what must exist for it to resolve. */
export type Check =
  | { kind: 'invalid'; reason: InvalidLinkReason }
  | { kind: 'uuid'; uuid: string; tables: string[] }
  | { kind: 'toh'; toh: string }
  | { kind: 'folio-side'; toh: string; side: number };

/** What must exist for a link to resolve, or why it cannot. */
export const checkFor = (fields: LinkFields): Check => {
  if (fields.status === 'not-found') {
    return { kind: 'invalid', reason: 'marked-not-found' };
  }
  const uuid = fields.uuid?.toLowerCase();
  if (uuid) {
    if (!isUuid(uuid)) return { kind: 'invalid', reason: 'missing-target' };
    // A link without a type may name anything a link can point at.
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

/** What the existence probes found. */
export type Found = {
  /** Existing uuids, by link type. */
  uuids: Map<string, Set<string>>;
  tohs: Set<string>;
  /** Folio sides catalogued under each Toh. */
  sides: Map<string, number>;
};

/** Whether a checked link's target was found. */
export const resolves = (
  check: Exclude<Check, { kind: 'invalid' }>,
  found: Found,
): boolean => {
  switch (check.kind) {
    case 'uuid':
      return check.tables.some((type) =>
        found.uuids.get(type)?.has(check.uuid),
      );
    case 'toh':
      return found.tohs.has(check.toh);
    case 'folio-side':
      return check.side >= 1 && check.side <= (found.sides.get(check.toh) ?? 0);
  }
};
