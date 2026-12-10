import type { CommentMentionInput } from '@eightyfourthousand/data-access';
import type { GraphQLClient } from '../graphql-client';
import { graphql } from '../generated';
import {
  commentResultFromGraphQL,
  type CommentMutationResult,
} from './comment-fields';

const REPLY_TO_COMMENT_MUTATION = graphql(`
  mutation ReplyToComment(
    $parentUuid: ID!
    $content: String!
    $mentions: [CommentMentionInput!]
  ) {
    replyToComment(
      parentUuid: $parentUuid
      content: $content
      mentions: $mentions
    ) {
      success
      error
      comment {
        ...CommentThreadFields
      }
    }
  }
`);

/**
 * Reply to a comment. The reply inherits its parent's scope.
 * Requires editor.edit permission.
 */
export const replyToComment = async ({
  client,
  parentUuid,
  content,
  mentions,
}: {
  client: GraphQLClient;
  parentUuid: string;
  content: string;
  /** Works the reply refers to, in order. */
  mentions?: CommentMentionInput[];
}): Promise<CommentMutationResult> => {
  const response = await client.request(REPLY_TO_COMMENT_MUTATION, {
    parentUuid,
    content,
    mentions,
  });

  return commentResultFromGraphQL(response.replyToComment);
};
