import type { CommentMentionInput } from '@eightyfourthousand/data-access';
import type { GraphQLClient } from '../graphql-client';
import { graphql } from '../generated';
import {
  commentResultFromGraphQL,
  type CommentMutationResult,
} from './comment-fields';

const UPDATE_COMMENT_MUTATION = graphql(`
  mutation UpdateComment(
    $uuid: ID!
    $content: String!
    $mentions: [CommentMentionInput!]
  ) {
    updateComment(uuid: $uuid, content: $content, mentions: $mentions) {
      success
      error
      comment {
        ...CommentThreadFields
      }
    }
  }
`);

/**
 * Edit a comment's body and, when `mentions` is given, replace its mentions.
 * The author only. Requires editor.edit permission.
 */
export const updateComment = async ({
  client,
  uuid,
  content,
  mentions,
}: {
  client: GraphQLClient;
  uuid: string;
  content: string;
  /** Replaces the comment's mentions; absent leaves them as they are. */
  mentions?: CommentMentionInput[];
}): Promise<CommentMutationResult> => {
  const response = await client.request(UPDATE_COMMENT_MUTATION, {
    uuid,
    content,
    mentions,
  });

  return commentResultFromGraphQL(response.updateComment);
};
