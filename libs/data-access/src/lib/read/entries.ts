import type { GlossaryEntry } from '../glossary/entry/types';
import { getGlossaryEntries } from '../glossary/entry/read';
import type { DataClient } from '../types';
import { chunk } from './paging';

/** Entries per `read_glossary_entries` call; the uuids go in the request body. */
const ENTRY_BATCH = 500;

/** Reads each term's full draft entry; throws when one is missing or a read fails. */
export const readDraftEntries = async (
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
