import {
  createComment,
  createCommentAnchor,
  deleteComment,
  deleteCommentAnchor,
  replyToComment,
  resolveComment,
  setCommentTags,
  updateComment,
  type CommentAnchorDeleteResult,
  type CommentAnchorWriteResult,
  type CommentDeleteResult,
  type CommentWriteResult,
} from '@eightyfourthousand/data-access';
import {
  requireEditorReadPermission,
  type GraphQLContext,
} from '../../context';

interface CreateCommentInput {
  entityUuid: string;
  entityType: string;
  content: string;
}

interface CreateCommentAnchorInput {
  commentUuid: string;
  passageUuid: string;
  start: number;
  end: number;
  toh?: string | null;
}

const failed = (error: string): CommentWriteResult => ({
  success: false,
  error,
});

const deleteFailed = (error: string): CommentDeleteResult => ({
  success: false,
  deletedUuids: [],
  error,
});

const anchorFailed = (error: string): CommentAnchorWriteResult => ({
  success: false,
  error,
});

const anchorDeleteFailed = (error: string): CommentAnchorDeleteResult => ({
  success: false,
  error,
});

/**
 * Comment mutations.
 *
 * All gate on `editor.read` and answer a refusal as data rather than
 * throwing, so a client reads it from the result like any other outcome. The
 * author is the session's user throughout; no mutation takes one as input.
 */
export const commentMutations = {
  createComment: async (
    _parent: unknown,
    args: { input: CreateCommentInput },
    ctx: GraphQLContext,
  ): Promise<CommentWriteResult> => {
    const permission = await requireEditorReadPermission(ctx);
    if (!permission.ok) return failed(permission.error);

    try {
      return await createComment({
        client: ctx.supabase,
        entityUuid: args.input.entityUuid,
        entityType: args.input.entityType,
        content: args.input.content,
        userUuid: permission.session.userId,
      });
    } catch (error) {
      console.error('Unexpected error creating comment:', error);
      return failed(error instanceof Error ? error.message : 'Unknown error');
    }
  },

  replyToComment: async (
    _parent: unknown,
    args: { parentUuid: string; content: string },
    ctx: GraphQLContext,
  ): Promise<CommentWriteResult> => {
    const permission = await requireEditorReadPermission(ctx);
    if (!permission.ok) return failed(permission.error);

    try {
      return await replyToComment({
        client: ctx.supabase,
        parentUuid: args.parentUuid,
        content: args.content,
        userUuid: permission.session.userId,
      });
    } catch (error) {
      console.error('Unexpected error replying to comment:', error);
      return failed(error instanceof Error ? error.message : 'Unknown error');
    }
  },

  updateComment: async (
    _parent: unknown,
    args: { uuid: string; content: string },
    ctx: GraphQLContext,
  ): Promise<CommentWriteResult> => {
    const permission = await requireEditorReadPermission(ctx);
    if (!permission.ok) return failed(permission.error);

    try {
      const result = await updateComment({
        client: ctx.supabase,
        uuid: args.uuid,
        content: args.content,
        userUuid: permission.session.userId,
      });
      // Drop any cached mentions for this comment so the returned row reads
      // what was just written rather than an earlier load in the same request.
      ctx.loaders.commentMentionsByCommentUuid.clear(args.uuid);
      return result;
    } catch (error) {
      console.error('Unexpected error updating comment:', error);
      return failed(error instanceof Error ? error.message : 'Unknown error');
    }
  },

  resolveComment: async (
    _parent: unknown,
    args: { uuid: string; resolved: boolean },
    ctx: GraphQLContext,
  ): Promise<CommentWriteResult> => {
    const permission = await requireEditorReadPermission(ctx);
    if (!permission.ok) return failed(permission.error);

    try {
      return await resolveComment({
        client: ctx.supabase,
        uuid: args.uuid,
        resolved: args.resolved,
        userUuid: permission.session.userId,
      });
    } catch (error) {
      console.error('Unexpected error resolving comment:', error);
      return failed(error instanceof Error ? error.message : 'Unknown error');
    }
  },

  setCommentTags: async (
    _parent: unknown,
    args: { uuid: string; tags: string[] },
    ctx: GraphQLContext,
  ): Promise<CommentWriteResult> => {
    const permission = await requireEditorReadPermission(ctx);
    if (!permission.ok) return failed(permission.error);

    try {
      return await setCommentTags({
        client: ctx.supabase,
        uuid: args.uuid,
        tags: args.tags,
      });
    } catch (error) {
      console.error('Unexpected error tagging comment:', error);
      return failed(error instanceof Error ? error.message : 'Unknown error');
    }
  },

  deleteComment: async (
    _parent: unknown,
    args: { uuid: string },
    ctx: GraphQLContext,
  ): Promise<CommentDeleteResult> => {
    const permission = await requireEditorReadPermission(ctx);
    if (!permission.ok) return deleteFailed(permission.error);

    try {
      return await deleteComment({
        client: ctx.supabase,
        uuid: args.uuid,
        userUuid: permission.session.userId,
      });
    } catch (error) {
      console.error('Unexpected error deleting comment:', error);
      return deleteFailed(
        error instanceof Error ? error.message : 'Unknown error',
      );
    }
  },

  createCommentAnchor: async (
    _parent: unknown,
    args: { input: CreateCommentAnchorInput },
    ctx: GraphQLContext,
  ): Promise<CommentAnchorWriteResult> => {
    const permission = await requireEditorReadPermission(ctx);
    if (!permission.ok) return anchorFailed(permission.error);

    try {
      return await createCommentAnchor({
        client: ctx.supabase,
        commentUuid: args.input.commentUuid,
        passageUuid: args.input.passageUuid,
        start: args.input.start,
        end: args.input.end,
        toh: args.input.toh,
      });
    } catch (error) {
      console.error('Unexpected error creating comment anchor:', error);
      return anchorFailed(
        error instanceof Error ? error.message : 'Unknown error',
      );
    }
  },

  deleteCommentAnchor: async (
    _parent: unknown,
    args: { uuid: string },
    ctx: GraphQLContext,
  ): Promise<CommentAnchorDeleteResult> => {
    const permission = await requireEditorReadPermission(ctx);
    if (!permission.ok) return anchorDeleteFailed(permission.error);

    try {
      return await deleteCommentAnchor({
        client: ctx.supabase,
        uuid: args.uuid,
        userUuid: permission.session.userId,
      });
    } catch (error) {
      console.error('Unexpected error deleting comment anchor:', error);
      return anchorDeleteFailed(
        error instanceof Error ? error.message : 'Unknown error',
      );
    }
  },
};
