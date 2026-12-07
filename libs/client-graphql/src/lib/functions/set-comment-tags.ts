import type { GraphQLClient } from '../graphql-client';
import { graphql } from '../generated';
import {
  commentResultFromGraphQL,
  type CommentMutationResult,
} from './comment-fields';

const SET_COMMENT_TAGS_MUTATION = graphql(`
  mutation SetCommentTags($uuid: ID!, $tags: [String!]!) {
    setCommentTags(uuid: $uuid, tags: $tags) {
      success
      error
      comment {
        ...CommentThreadFields
      }
    }
  }
`);

/**
 * Replace a comment's tags, root or reply.
 * Requires editor.edit permission.
 */
export const setCommentTags = async ({
  client,
  uuid,
  tags,
}: {
  client: GraphQLClient;
  uuid: string;
  tags: string[];
}): Promise<CommentMutationResult> => {
  const response = await client.request(SET_COMMENT_TAGS_MUTATION, {
    uuid,
    tags,
  });

  return commentResultFromGraphQL(response.setCommentTags);
};
