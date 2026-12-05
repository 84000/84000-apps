import type { GraphQLClient } from 'graphql-request';
import { graphql } from '../generated';
import type { WorkFilter } from '../generated/graphql';

const DEFAULT_PAGE_SIZE = 200;

const GET_WORK_UUIDS = graphql(`
  query GetWorkUuids($cursor: String, $limit: Int, $filter: WorkFilter) {
    works(cursor: $cursor, limit: $limit, filter: $filter) {
      items {
        uuid
      }
      pageInfo {
        nextCursor
        hasMoreAfter
      }
    }
  }
`);

/**
 * Get work UUIDs with optional filtering.
 * @param client - GraphQL client
 * @param filter - Optional filter criteria (e.g., maxPages)
 * @param limit - Optional limit on total results (fetches all pages if not specified)
 */
export async function getTranslationUuids({
  client,
  filter,
  limit,
}: {
  client: GraphQLClient;
  filter?: WorkFilter;
  limit?: number;
}): Promise<string[]> {
  try {
    // Single request - no pagination needed for static params
    const response = await client.request(GET_WORK_UUIDS, {
      cursor: null,
      limit: limit ?? DEFAULT_PAGE_SIZE,
      filter,
    });

    return response.works.items.map((w) => w.uuid);
  } catch (error) {
    console.error('Error fetching translation UUIDs:', error);
    return [];
  }
}
