import { z } from 'zod';
import {
  getWorkCommentDetails,
  type CommentThreadDetail,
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
    .describe('Work UUID — provide this or toh, not both.'),
  toh: z
    .string()
    .optional()
    .describe(
      'Tohoku catalog number (e.g. "toh60", "Toh 60", "60") — provide this or workUuid, not both.',
    ),
  tag: z
    .string()
    .optional()
    .describe('Optional tag filter, e.g. "pending".'),
  resolved: z
    .boolean()
    .optional()
    .describe(
      'Optional resolved-state filter: false for unresolved only, true for resolved only, omit for both.',
    ),
  source: commentSourceSchema,
};

/**
 * Studio MCP read tool: list one work's comment threads (including passage
 * anchors, structured mentions, tags, resolved state, and plain-text bodies).
 */
export function createListWorkCommentsTool(
  client: DataClient,
): McpToolDefinition {
  return {
    name: 'list-work-comments',
    description:
      'List comment threads on a draft work (by workUuid or toh), optionally filtered by tag (e.g. "pending") and resolved state. Each thread includes uuid, tags, resolved state, plain-text body (no HTML), structured mentions (target workUuid, toh, linkType, entity, label), passage anchors (annotationUuid, passageUuid, passageLabel, start, end, text), and replies. Bibliography and glossary comments appear with empty anchors. Comments are draft-only and require editor.read; callers without editor access or passing source: "published" receive an empty list. ' +
      CONVERT_PENDING_LINK_GUIDANCE,
    inputSchema,
    annotations: {
      title: 'List Work Comments',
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

      try {
        const multiWork = lookup.works.length > 1;
        const byUuid = new Map<string, CommentThreadDetail>();
        for (const work of lookup.works) {
          const threads = await getWorkCommentDetails({
            client,
            workUuid: work.uuid,
            tag,
            resolved,
            source: 'draft',
          });
          if (!threads) {
            return errorResult(
              `Failed to read comments for work ${work.uuid}.`,
            );
          }
          for (const thread of threads) {
            byUuid.set(thread.uuid, multiWork ? { ...thread, work } : thread);
          }
        }

        const comments = [...byUuid.values()].sort(
          (a, b) =>
            Date.parse(a.createdAt) - Date.parse(b.createdAt) ||
            a.uuid.localeCompare(b.uuid),
        );

        return jsonResult({
          work: lookup.works[0],
          ...(multiWork ? { works: lookup.works } : {}),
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
