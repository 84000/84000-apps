import type { CommentThread } from '@eightyfourthousand/data-access';
import { graphql } from '../generated';
import type { CreateCommentMutation } from '../generated/graphql';
import { commentFromGraphQL } from '../mappers';

/** One comment's own fields and its author, without replies. */
graphql(`
  fragment UserInfoFields on UserInfo {
    id
    displayName
    avatarUrl
  }
`);

/** What a comment mentions, for the reads that ask for it. */
graphql(`
  fragment CommentMentionFields on CommentMention {
    uuid
    entity
    linkType
    workUuid
    toh
    label
  }
`);

graphql(`
  fragment CommentFields on Comment {
    uuid
    content
    createdAt
    updatedAt
    resolvedAt
    tags
    replyCount
    author {
      ...UserInfoFields
    }
    resolvedBy {
      ...UserInfoFields
    }
  }
`);

/**
 * The comment selection every comment mutation returns.
 *
 * Two levels of replies, matching what the server nests by default: a GraphQL
 * selection cannot recurse, so each level is spelled out. A branch with more
 * replies than this carries them in `replyCount` and is opened with
 * `comment(uuid:)`.
 */
graphql(`
  fragment CommentThreadFields on Comment {
    ...CommentFields
    replies {
      ...CommentFields
      replies {
        ...CommentFields
      }
    }
  }
`);

/** What every comment mutation but `deleteComment` answers with. */
export interface CommentMutationResult {
  success: boolean;
  comment?: CommentThread;
  error?: string;
}

/** Every comment mutation selects its `CommentResult` alike. */
export const commentResultFromGraphQL = (
  result: CreateCommentMutation['createComment'],
): CommentMutationResult => ({
  success: result.success,
  ...(result.comment ? { comment: commentFromGraphQL(result.comment) } : {}),
  ...(result.error ? { error: result.error } : {}),
});
