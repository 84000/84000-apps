import type { DataClient } from '@eightyfourthousand/data-access';
import type { McpToolDefinition } from '../../types';

import { createGetCommentTool } from './get-comment';
import { createListCommentsMentioningTool } from './list-comments-mentioning';
import { createListWorkCommentsTool } from './list-work-comments';
import { createResolveCommentTool } from './resolve-comment';

export const COMMENT_READ_TOOL_NAMES = [
  'list-work-comments',
  'list-comments-mentioning',
  'get-comment',
] as const;

export const COMMENT_WRITE_TOOL_NAMES = ['resolve-comment'] as const;

/**
 * Draft-only studio comment read tools. Listed for roles holding `editor.read`;
 * each handler also checks `editor.read` and returns no comments for
 * `source: "published"`.
 */
export function createCommentReadTools(client: DataClient): McpToolDefinition[] {
  return [
    createListWorkCommentsTool(client),
    createListCommentsMentioningTool(client),
    createGetCommentTool(client),
  ];
}

/**
 * Studio comment write tools. Listed for `editor+`; the handler also checks
 * `editor.edit` and writes under `public.comments` RLS.
 */
export function createCommentWriteTools(
  client: DataClient,
  userId: string,
): McpToolDefinition[] {
  return [createResolveCommentTool(client, userId)];
}

export { createGetCommentTool } from './get-comment';
export { createListCommentsMentioningTool } from './list-comments-mentioning';
export { createListWorkCommentsTool } from './list-work-comments';
export { createResolveCommentTool } from './resolve-comment';
export { CONVERT_PENDING_LINK_GUIDANCE } from './shared';
