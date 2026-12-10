import type { CommentMentionInput } from '@eightyfourthousand/data-access';
import type { GraphQLClient } from '../graphql-client';
import { graphql } from '../generated';
import {
  commentResultFromGraphQL,
  type CommentMutationResult,
} from './comment-fields';

const CREATE_COMMENT_MUTATION = graphql(`
  mutation CreateComment($input: CreateCommentInput!) {
    createComment(input: $input) {
      success
      error
      comment {
        ...CommentThreadFields
      }
    }
  }
`);

/**
 * Start a comment thread on an entity.
 * Requires editor.edit permission.
 */
export const createComment = async ({
  client,
  entityUuid,
  entityType,
  content,
  mentions,
}: {
  client: GraphQLClient;
  entityUuid: string;
  entityType: string;
  content: string;
  /** Works the comment refers to, in order. */
  mentions?: CommentMentionInput[];
}): Promise<CommentMutationResult> => {
  const response = await client.request(CREATE_COMMENT_MUTATION, {
    input: { entityUuid, entityType, content, mentions },
  });

  return commentResultFromGraphQL(response.createComment);
};
