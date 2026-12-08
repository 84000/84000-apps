import type { GraphQLClient } from '../graphql-client';
import { graphql } from '../generated';
import {
  commentResultFromGraphQL,
  type CommentMutationResult,
} from './comment-fields';

const UPDATE_COMMENT_MUTATION = graphql(`
  mutation UpdateComment($uuid: ID!, $content: String!) {
    updateComment(uuid: $uuid, content: $content) {
      success
      error
      comment {
        ...CommentThreadFields
      }
    }
  }
`);

/**
 * Edit a comment's body. The author only.
 * Requires editor.edit permission.
 */
export const updateComment = async ({
  client,
  uuid,
  content,
}: {
  client: GraphQLClient;
  uuid: string;
  content: string;
}): Promise<CommentMutationResult> => {
  const response = await client.request(UPDATE_COMMENT_MUTATION, {
    uuid,
    content,
  });

  return commentResultFromGraphQL(response.updateComment);
};
