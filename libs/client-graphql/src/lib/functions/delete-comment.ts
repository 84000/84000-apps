import type { GraphQLClient } from '../graphql-client';
import { graphql } from '../generated';

const DELETE_COMMENT_MUTATION = graphql(`
  mutation DeleteComment($uuid: ID!) {
    deleteComment(uuid: $uuid) {
      success
      deletedUuids
      error
    }
  }
`);

/**
 * The outcome of a delete. `deletedUuids` names the comment together with every
 * reply that cascaded with it, so a panel can drop them all without refetching.
 */
export interface DeleteCommentResult {
  success: boolean;
  deletedUuids: string[];
  error?: string;
}

/**
 * Delete a comment and every reply below it. The author only.
 *
 * Leaves the `comment` annotation anchoring the thread in place — the editor
 * removes that mark through a normal passage save.
 * Requires editor.edit permission.
 */
export const deleteComment = async ({
  client,
  uuid,
}: {
  client: GraphQLClient;
  uuid: string;
}): Promise<DeleteCommentResult> => {
  const response = await client.request(DELETE_COMMENT_MUTATION, { uuid });

  const { success, deletedUuids, error } = response.deleteComment;

  return { success, deletedUuids, ...(error ? { error } : {}) };
};
