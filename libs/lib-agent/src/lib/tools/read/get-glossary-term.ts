import { z } from 'zod';
import type { DataClient } from '@eightyfourthousand/data-access';
import {
  CONTENT_SOURCES,
  getGlossaryEntry,
  getGlossaryEntryAuthority,
  getGlossaryInstance,
} from '@eightyfourthousand/data-access';
import type { McpToolDefinition } from '../../types';
import { jsonResult, errorResult } from './util';

const inputSchema = {
  uuid: z.uuid().describe('The UUID of the glossary term'),
  source: z
    .enum(CONTENT_SOURCES)
    .optional()
    .describe(
      'Which copy to read: "published" (default) is the house rendering as published, which is what binds a translator; "draft" is the editor\u2019s current state, including terminology still under editorial review, and adds the full stored entry as `entry`. A work still in preparation is reachable only under "draft".',
    ),
};

export function createGetGlossaryTermTool(
  client: DataClient,
): McpToolDefinition {
  return {
    name: 'get-glossary-term',
    description:
      'Retrieve a single glossary term by UUID, including names in all languages, definition, and attestations. Reads the published snapshot by default; pass source: "draft" for a work still in preparation. With source: "draft" (needs editor.read) the result also holds `entry`, the full stored entry as apply-work-edits reports it as `before`: authorityUuid, definition, definitionRend, glossMode and every name with its language, content, contentTransformed, termType, attestation and nameUuid, root first; and `authorityRecord`, the authority\u2019s uuid, xmlId and headword. Read it before editing an entry.',
    inputSchema,
    annotations: {
      title: 'Get Glossary Term',
      readOnlyHint: true,
      openWorldHint: false,
    },
    handler: async ({ uuid, source }) => {
      const term = await getGlossaryInstance({ client, uuid, source });
      if (!term) {
        return errorResult(`No glossary term found for UUID: ${uuid}`);
      }
      // The published snapshot has no more than the term; the full entry is
      // read from the draft tables.
      if (source !== 'draft') return jsonResult(term);

      // The term's own uuid: `uuid` may name a child that resolved to its parent.
      const read = await getGlossaryEntry({
        client,
        workUuid: term.workUuid,
        uuid: term.uuid,
      });
      if (read.status === 'failed') {
        return errorResult(
          `Could not read glossary entry ${term.uuid}: ${read.error}`,
        );
      }
      if (read.status === 'not-found') {
        return errorResult(
          `No glossary entry found for UUID: ${term.uuid} in work ${term.workUuid}`,
        );
      }
      const authority = await getGlossaryEntryAuthority({
        client,
        uuid: read.entry.authorityUuid,
      });
      if (authority.status === 'failed') {
        return errorResult(
          `Could not read authority ${read.entry.authorityUuid}: ${authority.error}`,
        );
      }
      return jsonResult({
        ...term,
        entry: read.entry,
        authorityRecord:
          authority.status === 'found' ? authority.authority : null,
      });
    },
  };
}
