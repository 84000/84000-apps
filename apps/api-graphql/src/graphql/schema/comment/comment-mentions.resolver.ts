import {
  getCommentsMentioning,
  type Comment,
  type CommentMention,
} from '@eightyfourthousand/data-access';
import type { GraphQLContext } from '../../context';

/**
 * Field resolver for `Comment.mentions`. Batched across every comment in the
 * request, so a list of comments costs one read.
 */
export const commentMentionsResolver = (
  parent: Comment,
  _args: unknown,
  ctx: GraphQLContext,
): Promise<CommentMention[]> =>
  ctx.loaders.commentMentionsByCommentUuid.load(parent.uuid);

/**
 * Query resolver for `commentsMentioning`. Gated by the comments RLS, like
 * `comment`.
 */
export const commentsMentioningQueryResolver = (
  _parent: unknown,
  args: {
    workUuid?: string | null;
    toh?: string | null;
    tag?: string | null;
    resolved?: boolean | null;
  },
  ctx: GraphQLContext,
) =>
  getCommentsMentioning({
    client: ctx.supabase,
    workUuid: args.workUuid ?? undefined,
    toh: args.toh ?? undefined,
    tag: args.tag ?? undefined,
    resolved: args.resolved ?? undefined,
    source: ctx.source,
  });
