import { z } from 'zod';
import {
  getCommentThreadDetail,
  type DataClient,
} from '@eightyfourthousand/data-access';
import type { McpToolDefinition } from '../../types';
import { errorResult, jsonResult } from '../read/util';
import {
  CONVERT_PENDING_LINK_GUIDANCE,
  checkCommentReadAccess,
  commentSourceSchema,
} from './shared';

const inputSchema = {
  uuid: z
    .string()
    .describe('Comment UUID (root or reply). Returns the full thread.'),
  source: commentSourceSchema,
};

/**
 * Studio MCP read tool: fetch one comment thread by UUID.
 */
export function createGetCommentTool(client: DataClient): McpToolDefinition {
  return {
    name: 'get-comment',
    description:
      'Get a single comment thread by UUID (root or reply), returning uuid, tags, resolved state, plain-text body (no HTML), structured mentions (target workUuid, toh, linkType, entity, label), passage anchors (annotationUuid, passageUuid, passageLabel, start, end, text), replies, and host work metadata. Comments are draft-only and require editor.read; callers without editor access or passing source: "published" receive no comment. ' +
      CONVERT_PENDING_LINK_GUIDANCE,
    inputSchema,
    annotations: {
      title: 'Get Comment',
      readOnlyHint: true,
      openWorldHint: false,
    },
    handler: async ({ uuid, source }) => {
      const access = await checkCommentReadAccess(client, source);
      if (access === 'error') {
        return errorResult('Failed to verify editor.read permission.');
      }
      if (access === 'empty') {
        return jsonResult({ comment: null });
      }

      try {
        const result = await getCommentThreadDetail({
          client,
          uuid,
          source: 'draft',
        });

        if (result.status === 'not-found') {
          return errorResult(`No comment found for UUID: ${uuid}`);
        }
        if (result.status === 'error') {
          return errorResult(result.error);
        }

        return jsonResult({ comment: result.thread });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return errorResult(message);
      }
    },
  };
}
