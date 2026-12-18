import type { GraphQLClient } from '../graphql-client';
import { graphql } from '../generated';
import { commentsFromGraphQL } from '../mappers';
import type { PassageComments } from './get-passage-comments';

/** The `type` a work-level unanchored comment list carries. */
export const WORK_COMMENTS_TYPE = 'work';

const GET_WORK_COMMENTS = graphql(`
  query GetWorkComments($uuid: ID!) {
    work(uuid: $uuid) {
      uuid
      workComments {
        ...CommentThreadFields
      }
    }
  }
`);

/**
 * Unanchored comment threads written directly on a work (e.g. from the
 * Comments panel), shaped like a `PassageComments` entry so the panel lists
 * them alongside passage, bibliography and glossary threads.
 */
export async function getWorkComments({
  client,
  workUuid,
}: {
  client: GraphQLClient;
  workUuid: string;
}): Promise<PassageComments[]> {
  try {
    const response = await client.request(GET_WORK_COMMENTS, {
      uuid: workUuid,
    });

    const threads = commentsFromGraphQL(response.work?.workComments ?? []);
    if (threads.length === 0) return [];

    return [
      {
        passageUuid: workUuid,
        label: '',
        type: WORK_COMMENTS_TYPE,
        sort: Number.MAX_SAFE_INTEGER,
        anchored: [],
        unanchored: threads,
      },
    ];
  } catch (error) {
    console.error('Error fetching work comments:', error);
    return [];
  }
}
