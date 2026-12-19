import type { GraphQLClient } from '../graphql-client';
import { graphql } from '../generated';

const DELETE_COMMENT_ANCHOR_MUTATION = graphql(`
  mutation DeleteCommentAnchor($uuid: ID!) {
    deleteCommentAnchor(uuid: $uuid) {
      success
      uuid
      error
    }
  }
`);

export type DeleteCommentAnchorResult = {
  success: boolean;
  uuid?: string;
  error?: string;
};

/**
 * Remove one `type = 'comment'` anchor row from a passage.
 * Requires editor.read permission (and authorship or editor.edit).
 */
export const deleteCommentAnchor = async ({
  client,
  uuid,
}: {
  client: GraphQLClient;
  uuid: string;
}): Promise<DeleteCommentAnchorResult> => {
  const response = await client.request(DELETE_COMMENT_ANCHOR_MUTATION, {
    uuid,
  });

  const result = response.deleteCommentAnchor;
  return {
    success: result.success,
    ...(result.uuid ? { uuid: result.uuid } : {}),
    ...(result.error ? { error: result.error } : {}),
  };
};
