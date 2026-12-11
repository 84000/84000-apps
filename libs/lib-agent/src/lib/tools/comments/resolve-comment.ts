import { z } from 'zod';
import {
  checkPermission,
  commentHtmlToPlainText,
  getCommentByUuid,
  resolveComment,
  type Comment,
  type DataClient,
} from '@eightyfourthousand/data-access';
import type { McpToolDefinition } from '../../types';
import { errorResult, jsonResult } from '../read/util';
import { CONVERT_PENDING_LINK_GUIDANCE } from './shared';

const inputSchema = {
  uuid: z.string().describe('UUID of the comment thread root to resolve.'),
  dryRun: z
    .boolean()
    .optional()
    .describe(
      'Plan without writing. Run with dryRun: true first and show the editor the result before applying.',
    ),
};

const alreadyResolved = (comment: Comment, dryRun = false) =>
  jsonResult({
    success: true,
    dryRun,
    applied: false,
    alreadyResolved: true,
    message: 'Comment thread is already resolved; nothing changed.',
    comment: {
      uuid: comment.uuid,
      resolved: true,
      resolvedAt: comment.resolvedAt,
      resolvedBy: comment.resolvedBy ?? null,
    },
  });

/**
 * Studio MCP write tool: resolve a comment thread by UUID, with dry-run mode
 * and idempotent handling of already-resolved threads. Requires `editor.edit`.
 */
export function createResolveCommentTool(
  client: DataClient,
  userId: string,
): McpToolDefinition {
  return {
    name: 'resolve-comment',
    description:
      'Resolve a comment thread by its root UUID. Supports dryRun: true to preview without writing; run with dryRun: true first and show the editor the result before applying. Resolving an already-resolved thread changes nothing and reports that it was already resolved. Requires editor.edit permissions. ' +
      CONVERT_PENDING_LINK_GUIDANCE,
    inputSchema,
    annotations: {
      title: 'Resolve Comment',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    handler: async ({ uuid, dryRun }) => {
      const allowed = await checkPermission({
        client,
        permission: 'editor.edit',
      });
      if (allowed === null) {
        return errorResult('Failed to verify editor.edit permission.');
      }
      if (!allowed) {
        return errorResult(
          'This tool requires the editor.edit permission on the current account.',
        );
      }

      try {
        const existing = await getCommentByUuid({ client, uuid });
        if (existing.status === 'error') {
          return errorResult(existing.error);
        }
        if (existing.status === 'not-found') {
          return errorResult(`No comment found for UUID: ${uuid}`);
        }

        const { comment } = existing;
        if (comment.parentUuid) {
          return errorResult(
            `Comment ${uuid} is a reply; resolve its thread root instead.`,
          );
        }

        if (comment.resolvedAt) {
          return alreadyResolved(comment, dryRun);
        }

        if (dryRun) {
          return jsonResult({
            success: true,
            dryRun: true,
            applied: false,
            alreadyResolved: false,
            message: 'Dry run: would resolve comment thread.',
            comment: {
              uuid: comment.uuid,
              tags: comment.tags,
              body: commentHtmlToPlainText(comment.content),
              resolved: false,
              wouldResolve: true,
            },
          });
        }

        const written = await resolveComment({
          client,
          uuid: comment.uuid,
          resolved: true,
          userUuid: userId,
        });
        if (written.alreadyResolved && written.comment) {
          return alreadyResolved(written.comment);
        }
        if (!written.success) {
          return errorResult(written.error ?? 'Failed to resolve comment.');
        }

        return jsonResult({
          success: true,
          dryRun: false,
          applied: true,
          alreadyResolved: false,
          message: 'Resolved comment thread.',
          comment: {
            uuid: written.comment?.uuid ?? comment.uuid,
            resolved: true,
            resolvedAt: written.comment?.resolvedAt ?? null,
            resolvedBy: written.comment?.resolvedBy ?? userId,
          },
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return errorResult(message);
      }
    },
  };
}
