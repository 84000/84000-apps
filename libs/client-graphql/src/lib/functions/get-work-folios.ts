import type { GraphQLClient } from '../graphql-client';
import { graphql } from '../generated';
import type { Folio } from '@eightyfourthousand/data-access';

const GET_WORK_FOLIOS = graphql(`
  query GetWorkFolios(
    $uuid: ID!
    $toh: String!
    $page: Int
    $size: Int
    $offset: Int
  ) {
    work(uuid: $uuid) {
      folios(toh: $toh, page: $page, size: $size, offset: $offset) {
        uuid
        content
        volume
        folio
        side
      }
    }
  }
`);

/**
 * Get folios for a specific work, filtered by toh and paginated.
 */
export async function getWorkFolios({
  client,
  uuid,
  toh,
  page = 0,
  size = 10,
  offset,
}: {
  client: GraphQLClient;
  uuid: string;
  toh: string;
  page?: number;
  size?: number;
  offset?: number;
}): Promise<Folio[]> {
  try {
    const response = await client.request(GET_WORK_FOLIOS, {
      uuid,
      toh,
      page,
      size,
      offset,
    });

    return response.work?.folios ?? [];
  } catch (error) {
    console.error('Error fetching work folios:', error);
    return [];
  }
}
