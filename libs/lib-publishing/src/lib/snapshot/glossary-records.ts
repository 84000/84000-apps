/**
 * `raw/glossary.jsonl` records: each glossary entry as data-access reads it, plus the
 * fields only a reader needs.
 *
 * A draft record is the full entry `getGlossaryEntry` returns (the `before`
 * `apply-work-edits` reports for a glossary op) with reader-only fields added: its
 * anchor, English and alternatives, its authority's headword and standard definition,
 * and the definition the reader shows. A published version stores only what readers
 * show, so its records carry the uuids and reader-only fields alone.
 */

import {
  getGlossaryEntries,
  type DataClient,
  type GlossaryEntry,
} from '@eightyfourthousand/data-access';
import type { PublishedGlossaryTerm } from '../types';
import type { AuthorityRow } from './glossary';
import { chunk, readByIn } from './paging';

/** What a record needs beyond a term row. */
export interface GlossaryDetails {
  /** Each term's full entry by uuid; null for a published version. */
  entries: ReadonlyMap<string, GlossaryEntry> | null;
  /** Each term's authority's standard definition, `''` when it has none. */
  standardDefinitions: ReadonlyMap<string, string>;
}

/** Entries per `read_glossary_entries` call; the uuids go in the request body. */
const ENTRY_BATCH = 500;

/** Reader-only fields; the rest of a draft record is the entry itself. */
export interface GlossaryReaderFields {
  anchor: string;
  english: string | null;
  alternatives: string | null;
  authority: { uuid: string; headword: string | null; definition: string };
  /** The definition the reader shows, `''` when it shows none. */
  readerDefinition: string;
}

export type GlossaryRecord =
  | (GlossaryEntry & GlossaryReaderFields)
  | ({
      uuid: string;
      workUuid: string;
      authorityUuid: string;
    } & GlossaryReaderFields);

/** Authority uuid to its standard definition, `''` when it has none. Pure. */
export const standardDefinitionsOf = (
  authorities: readonly Pick<AuthorityRow, 'uuid' | 'definition'>[],
): Map<string, string> =>
  new Map(authorities.map((a) => [a.uuid, a.definition ?? '']));

/** Reads each term's full draft entry; throws when one is missing or a read fails. */
const readDraftEntries = async (
  client: DataClient,
  workUuid: string,
  uuids: readonly string[],
): Promise<Map<string, GlossaryEntry>> => {
  const out = new Map<string, GlossaryEntry>();
  for (const batch of chunk(uuids, ENTRY_BATCH)) {
    const entries = await getGlossaryEntries({
      client,
      workUuid,
      uuids: batch,
    });
    if (!entries) {
      throw new Error(`Failed reading draft glossary entries of ${workUuid}`);
    }
    for (const entry of entries) out.set(entry.uuid, entry);
  }
  const missing = uuids.filter((uuid) => !out.has(uuid));
  if (missing.length) {
    throw new Error(
      `${missing.length} glossary entries of ${workUuid} changed while they were read; request the glossary again.`,
    );
  }
  return out;
};

/**
 * The details of `terms`: full entries for a draft, and every authority's standard
 * definition. `standardDefinitions`, when the caller already read the authorities,
 * saves reading them again.
 */
export const readGlossaryDetails = async ({
  client,
  workUuid,
  source,
  terms,
  standardDefinitions,
}: {
  client: DataClient;
  workUuid: string;
  source: 'draft' | 'published';
  terms: readonly PublishedGlossaryTerm[];
  standardDefinitions?: ReadonlyMap<string, string>;
}): Promise<GlossaryDetails> => {
  const uuids = terms.map((t) => t.glossary_uuid);
  const entries =
    source === 'draft' ? await readDraftEntries(client, workUuid, uuids) : null;
  if (standardDefinitions) return { entries, standardDefinitions };
  const authorities = await readByIn<AuthorityRow & Record<string, unknown>>({
    client,
    table: 'authorities',
    columns: 'uuid, definition',
    column: 'uuid',
    values: [...new Set(terms.map((t) => t.authority_uuid))],
    idColumn: 'uuid',
    what: 'published glossary authorities',
  });
  return { entries, standardDefinitions: standardDefinitionsOf(authorities) };
};

/** One term's record. Throws when a draft term has no entry: a programming error. Pure. */
export const glossaryRecord = (
  term: PublishedGlossaryTerm,
  anchor: string,
  details: GlossaryDetails,
): GlossaryRecord => {
  const reader: GlossaryReaderFields = {
    anchor,
    english: term.english,
    alternatives: term.alternatives,
    authority: {
      uuid: term.authority_uuid,
      headword: term.headword,
      definition: details.standardDefinitions.get(term.authority_uuid) ?? '',
    },
    readerDefinition: term.definition ?? '',
  };
  if (!details.entries) {
    return {
      uuid: term.glossary_uuid,
      workUuid: term.work_uuid,
      authorityUuid: term.authority_uuid,
      ...reader,
    };
  }
  const entry = details.entries.get(term.glossary_uuid);
  if (!entry) throw new Error(`No entry read for term ${term.glossary_uuid}`);
  return { ...entry, ...reader };
};
