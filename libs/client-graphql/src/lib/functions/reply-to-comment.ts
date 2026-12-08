import type { GraphQLClient } from '../graphql-client';
import { graphql } from '../generated';
import {
  commentResultFromGraphQL,
  type CommentMutationResult,
} from './comment-fields';

const REPLY_TO_COMMENT_MUTATION = graphql(`
  mutation ReplyToComment($parentUuid: ID!, $content: String!) {
    replyToComment(parentUuid: $parentUuid, content: $content) {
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
}: {
  client: GraphQLClient;
  parentUuid: string;
  content: string;
}): Promise<CommentMutationResult> => {
  const response = await client.request(REPLY_TO_COMMENT_MUTATION, {
    parentUuid,
    content,
  });

  return commentResultFromGraphQL(response.replyToComment);
};
