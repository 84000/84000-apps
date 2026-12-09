import type { GraphQLClient } from '../graphql-client';
import { graphql } from '../generated';

const GET_WORK_COMMENT_THREADS = graphql(`
  query GetWorkCommentThreads($workUuid: ID!) {
    workCommentThreads(workUuid: $workUuid) {
      threadUuid
      entityType
      entityUuid
      passageUuids
      anchored
      tags
      resolvedAt
    }
  }
`);

/** One comment thread in a work: where it sits and what it carries. */
export type WorkCommentThreadEntry = {
  threadUuid: string;
  /** `passage`, `bibliography` or `glossary`. */
  entityType: string;
  entityUuid: string;
  /** The passages placing the thread. Empty off the text. */
  passageUuids: string[];
  /** Whether passage marks place it; `passageUuids` are then the marks'. */
  anchored: boolean;
  /** Every tag on the thread, replies included. */
  tags: string[];
  resolvedAt?: string;
};

/** Every comment thread in one work, oldest first. Null when the read fails. */
export async function getWorkCommentThreads({
  client,
  workUuid,
}: {
  client: GraphQLClient;
  workUuid: string;
}): Promise<WorkCommentThreadEntry[] | null> {
  try {
    const response = await client.request(GET_WORK_COMMENT_THREADS, {
      workUuid,
    });
    if (!response.workCommentThreads) return null;

    return response.workCommentThreads.map(({ resolvedAt, ...thread }) => ({
      ...thread,
      ...(resolvedAt ? { resolvedAt } : {}),
    }));
  } catch (error) {
    console.error('Error fetching work comment threads:', error);
    return null;
  }
}
