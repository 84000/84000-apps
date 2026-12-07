import type { GraphQLClient } from '../graphql-client';
import { graphql } from '../generated';
import {
  commentResultFromGraphQL,
  type CommentMutationResult,
} from './comment-fields';

const RESOLVE_COMMENT_MUTATION = graphql(`
  mutation ResolveComment($uuid: ID!, $resolved: Boolean!) {
    resolveComment(uuid: $uuid, resolved: $resolved) {
      success
      error
      comment {
        ...CommentThreadFields
      }
    }
  }
`);

/**
 * Resolve or un-resolve a thread, addressed by its root.
 * Requires editor.edit permission.
 */
export const resolveComment = async ({
  client,
  uuid,
  resolved,
}: {
  client: GraphQLClient;
  uuid: string;
  resolved: boolean;
}): Promise<CommentMutationResult> => {
  const response = await client.request(RESOLVE_COMMENT_MUTATION, {
    uuid,
    resolved,
  });

  return commentResultFromGraphQL(response.resolveComment);
};
