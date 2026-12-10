import type {
  CommentMention,
  CommentThread,
  CommentThreads,
} from '@eightyfourthousand/data-access';
import { userInfoFromGraphQL, type GraphQLUserInfo } from './user-info';

/**
 * GraphQL Comment type
 */
export type GraphQLComment = {
  uuid: string;
  content: string;
  createdAt: string;
  updatedAt?: string | null;
  resolvedAt?: string | null;
  tags?: string[] | null;
  replyCount?: number | null;
  author: GraphQLUserInfo;
  resolvedBy?: GraphQLUserInfo | null;
  replies?: GraphQLComment[] | null;
  mentions?: GraphQLCommentMention[] | null;
};

/**
 * GraphQL CommentMention type
 */
export type GraphQLCommentMention = {
  uuid: string;
  entity: string;
  linkType: string;
  workUuid?: string | null;
  toh?: string | null;
  label: string;
};

/** A mention with absent fields left out, as the domain layer has them. */
export function commentMentionFromGraphQL({
  workUuid,
  toh,
  ...mention
}: GraphQLCommentMention): CommentMention {
  return {
    ...mention,
    ...(workUuid ? { workUuid } : {}),
    ...(toh ? { toh } : {}),
  };
}

/**
 * Convert a GraphQL comment to the internal CommentThread type.
 *
 * Nullable fields become absent rather than null, matching the domain layer.
 * `updatedAt` is the exception: the column is NOT NULL and equals `createdAt`
 * until a first edit, so a null can only mean the field was not selected.
 */
export function commentFromGraphQL(comment: GraphQLComment): CommentThread {
  const thread: CommentThread = {
    uuid: comment.uuid,
    content: comment.content,
    author: userInfoFromGraphQL(comment.author),
    createdAt: comment.createdAt,
    updatedAt: comment.updatedAt ?? comment.createdAt,
    tags: comment.tags ?? [],
    replies: comment.replies?.map(commentFromGraphQL) ?? [],
    // What the server says it has, not what this response carried — the two
    // differ wherever the selection stopped short of the branch.
    replyCount: comment.replyCount ?? comment.replies?.length ?? 0,
  };

  if (comment.mentions) {
    thread.mentions = comment.mentions.map(commentMentionFromGraphQL);
  }
  if (comment.resolvedAt) thread.resolvedAt = comment.resolvedAt;
  if (comment.resolvedBy) {
    thread.resolvedBy = userInfoFromGraphQL(comment.resolvedBy);
  }

  return thread;
}

/**
 * Convert a list of GraphQL comment threads to the internal CommentThreads type
 */
export function commentsFromGraphQL(
  comments?: GraphQLComment[] | null,
): CommentThreads {
  return comments?.map(commentFromGraphQL) ?? [];
}
