import type { GraphQLClient } from '../graphql-client';
import { graphql } from '../generated';
import type { Titles } from '@eightyfourthousand/data-access';
import { titlesFromGraphQL } from '../mappers';

const GET_WORK_TITLES = graphql(`
  query GetWorkWithTitles($uuid: ID!) {
    work(uuid: $uuid) {
      titles {
        uuid
        content
        language
        type
        attestation
      }
    }
  }
`);

/**
 * Get all titles for a work.
 */
export async function getTranslationTitles({
  client,
  uuid,
}: {
  client: GraphQLClient;
  uuid: string;
}): Promise<Titles> {
  try {
    const response = await client.request(GET_WORK_TITLES, { uuid });

    if (!response.work) {
      return [];
    }

    return titlesFromGraphQL(response.work.titles);
  } catch (error) {
    console.error('Error fetching translation titles:', error);
    return [];
  }
}
