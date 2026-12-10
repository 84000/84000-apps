import type { CommentThread } from '@eightyfourthousand/data-access';
import type { GraphQLClient } from '../graphql-client';
import { graphql } from '../generated';
import { commentFromGraphQL } from '../mappers';

const GET_COMMENTS_MENTIONING = graphql(`
  query GetCommentsMentioning(
    $workUuid: ID
    $toh: String
    $tag: String
    $resolved: Boolean
  ) {
    commentsMentioning(
      workUuid: $workUuid
      toh: $toh
      tag: $tag
      resolved: $resolved
    ) {
      workUuid
      passageUuid
      comment {
        ...CommentFields
        mentions {
          ...CommentMentionFields
        }
      }
    }
  }
`);

/** A comment that mentions a work, with where it sits. */
export type MentioningCommentEntry = {
  /** The comment alone: its replies are not read. */
  comment: CommentThread;
  /** The work the comment sits on. */
  workUuid?: string;
  /** The passage it sits on; absent for bibliography and glossary comments. */
  passageUuid?: string;
};

/**
 * Every comment, root or reply, mentioning a work or anything in it, oldest
 * first. Name the work by `workUuid` or `toh`; `tag` and `resolved` filter.
 * Null when the read fails.
 */
export async function getCommentsMentioning({
  client,
  workUuid,
  toh,
  tag,
  resolved,
}: {
  client: GraphQLClient;
  workUuid?: string;
  toh?: string;
  tag?: string;
  resolved?: boolean;
}): Promise<MentioningCommentEntry[] | null> {
  try {
    const response = await client.request(GET_COMMENTS_MENTIONING, {
      workUuid,
      toh,
      tag,
      resolved,
    });
    if (!response.commentsMentioning) return null;

    return response.commentsMentioning.map(
      ({ comment, workUuid, passageUuid }) => ({
        comment: commentFromGraphQL(comment),
        ...(workUuid ? { workUuid } : {}),
        ...(passageUuid ? { passageUuid } : {}),
      }),
    );
  } catch (error) {
    console.error('Error fetching comments mentioning a work:', error);
    return null;
  }
}
