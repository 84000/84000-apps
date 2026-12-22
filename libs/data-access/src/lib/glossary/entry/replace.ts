import { replaceHtmlText } from '../../html/text-occurrences';
import type { DataClient } from '../../types';
import { getGlossaryEntry } from './read';
import { saveGlossaryEntries } from './save';
import type { GlossarySaveFailure } from './types';
import { getWorkGlossaryDefinitions } from './work-definitions';

/** One occurrence in an entry's definition, as its caller read it. */
export type GlossaryDefinitionOccurrence = {
  entryUuid: string;
  /** Where it starts, as `findHtmlTextOccurrences` reports it. */
  start: number;
  /** The definition it was found in. */
  definition: string;
};

export type ReplaceInGlossaryDefinitionsResult =
  | {
      success: true;
      replacedOccurrenceCount: number;
      /** The entries written, with their definitions as stored now. */
      entries: { uuid: string; definition: string | null }[];
    }
  | {
      success: false;
      reason: GlossarySaveFailure;
      error: string;
      /** The definitions may have been written all the same. */
      outcomeUnknown: boolean;
    };

/** Times a replace of every occurrence starts over when an entry changes under it. */
const ATTEMPTS = 3;

const failure = (reason: GlossarySaveFailure, error: string) => ({
  success: false as const,
  reason,
  error,
  outcomeUnknown: false,
});

type ReadDefinitions =
  | { ok: true; entries: { uuid: string; definition: string }[] }
  | { ok: false; failure: ReturnType<typeof failure> };

const readDefinitions = async (
  client: DataClient,
  workUuid: string,
  occurrence?: GlossaryDefinitionOccurrence,
): Promise<ReadDefinitions> => {
  if (!occurrence) {
    const entries = await getWorkGlossaryDefinitions({ client, workUuid });
    return entries
      ? { ok: true, entries }
      : {
          ok: false,
          failure: failure('failed', 'The definitions could not be read'),
        };
  }
  const { entryUuid: uuid, definition } = occurrence;
  const read = await getGlossaryEntry({ client, workUuid, uuid });
  if (read.status === 'failed') {
    return { ok: false, failure: failure('failed', read.error) };
  }
  if (read.status === 'not-found') {
    return {
      ok: false,
      failure: failure('not-found', 'The glossary entry no longer exists'),
    };
  }
  return read.entry.definition === definition
    ? { ok: true, entries: [{ uuid, definition }] }
    : {
        ok: false,
        failure: failure(
          'stale',
          'The definition has changed since it was read',
        ),
      };
};

/**
 * Replaces exact, case-sensitive occurrences of `searchText` in the text of a
 * work's own glossary definitions: every one in the work, or only
 * `occurrence`. Names and standard definitions are never touched.
 *
 * All of it is one transaction, guarded by the definitions it was made from,
 * so a definition someone else changes meanwhile is read again rather than
 * overwritten; a single occurrence is refused as stale instead.
 */
export const replaceInGlossaryDefinitions = async ({
  client,
  workUuid,
  searchText,
  replaceText,
  occurrence,
}: {
  client: DataClient;
  workUuid: string;
  searchText: string;
  replaceText: string;
  occurrence?: GlossaryDefinitionOccurrence;
}): Promise<ReplaceInGlossaryDefinitionsResult> => {
  if (!searchText) return failure('invalid', 'searchText is required');
  if (searchText === replaceText) {
    return { success: true, replacedOccurrenceCount: 0, entries: [] };
  }

  const attempts = occurrence ? 1 : ATTEMPTS;
  for (let attempt = 1; ; attempt += 1) {
    const read = await readDefinitions(client, workUuid, occurrence);
    if (!read.ok) return read.failure;

    let replacedOccurrenceCount = 0;
    const saves = read.entries.flatMap(({ uuid, definition }) => {
      const replaced = replaceHtmlText({
        html: definition,
        searchText,
        replaceText,
        start: occurrence?.start,
      });
      if (!replaced.replacementsApplied) return [];
      replacedOccurrenceCount += replaced.replacementsApplied;
      return [
        { uuid, change: { definition: replaced.html }, expect: { definition } },
      ];
    });
    if (occurrence && !saves.length) {
      return failure('stale', 'The occurrence is no longer in the definition');
    }

    const saved = await saveGlossaryEntries({ client, workUuid, saves });
    if (saved.success) {
      return {
        success: true,
        replacedOccurrenceCount,
        entries: saved.entries.map(({ uuid, definition }) => ({
          uuid,
          definition,
        })),
      };
    }
    // An entry changed or went after it was read.
    const moved = saved.reason === 'stale' || saved.reason === 'not-found';
    if (moved && attempt < attempts) continue;
    return {
      success: false,
      reason: saved.reason,
      error: saved.error,
      outcomeUnknown: saved.outcomeUnknown,
    };
  }
};
