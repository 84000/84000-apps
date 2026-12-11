import { z } from 'zod';
import {
  getMentioningCommentDetails,
  type DataClient,
} from '@eightyfourthousand/data-access';
import type { McpToolDefinition } from '../../types';
import { errorResult, jsonResult } from '../read/util';
import {
  CONVERT_PENDING_LINK_GUIDANCE,
  checkCommentReadAccess,
  commentSourceSchema,
  resolveSingleOrAliasedWork,
} from './shared';

const inputSchema = {
  workUuid: z
    .string()
    .optional()
    .describe('Target work UUID — provide this or toh, not both.'),
  toh: z
    .string()
    .optional()
    .describe(
      'Target work Tohoku number (e.g. "toh3887", "Toh 3887", "3887") — provide this or workUuid, not both.',
    ),
  tag: z
    .string()
    .nullable()
    .optional()
    .describe(
      'Filter by comment tag. Defaults to "pending". Pass null to include comments with any tag.',
    ),
  resolved: z
    .boolean()
    .nullable()
    .optional()
    .describe(
      'Filter by thread resolved state. Defaults to false (unresolved only). Pass true for resolved only, or null for both.',
    ),
  source: commentSourceSchema,
};

/**
 * Studio MCP read tool: find every comment across the library whose mention
 * points at a target work (defaulting to unresolved `pending` links).
 */
export function createListCommentsMentioningTool(
  client: DataClient,
): McpToolDefinition {
  return {
    name: 'list-comments-mentioning',
    description:
      'Find comments across the library whose structured mention points at a target work (or any folio, passage, glossary, or bibliography entry in it), by target workUuid or toh. Defaults to unresolved "pending" comments (tag: "pending", resolved: false); pass tag: null or resolved: null to widen. Each result includes uuid, tags, resolved state, plain-text body (no HTML), mentions, passage anchors (annotationUuid, passageUuid, passageLabel, start, end, text), replies, and the source work (uuid, toh, title). Comments are draft-only and require editor.read; callers without editor access or passing source: "published" receive an empty list. ' +
      CONVERT_PENDING_LINK_GUIDANCE,
    inputSchema,
    annotations: {
      title: 'List Comments Mentioning Work',
      readOnlyHint: true,
      openWorldHint: false,
    },
    handler: async ({ workUuid, toh, tag, resolved, source }) => {
      const access = await checkCommentReadAccess(client, source);
      if (access === 'error') {
        return errorResult('Failed to verify editor.read permission.');
      }
      if (access === 'empty') {
        return jsonResult({ count: 0, comments: [] });
      }

      const lookup = await resolveSingleOrAliasedWork(client, workUuid, toh);
      if (!lookup.ok) return lookup.result;

      const effectiveTag = tag === undefined ? 'pending' : (tag ?? undefined);
      const effectiveResolved =
        resolved === undefined ? false : (resolved ?? undefined);

      try {
        const comments = await getMentioningCommentDetails({
          client,
          workUuids: lookup.works.map((work) => work.uuid),
          tag: effectiveTag,
          resolved: effectiveResolved,
          source: 'draft',
        });

        if (!comments) {
          return errorResult(
            `Failed to read comments mentioning ${workUuid ?? toh}.`,
          );
        }

        return jsonResult({
          target: lookup.works[0],
          ...(lookup.works.length > 1 ? { targets: lookup.works } : {}),
          count: comments.length,
          comments,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return errorResult(message);
      }
    },
  };
}
