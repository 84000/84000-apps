import type { GraphQLClient } from '../graphql-client';
import { graphql } from '../generated';
import type { BibliographyEntries } from '@eightyfourthousand/data-access';

const GET_WORK_BIBLIOGRAPHY = graphql(`
  query GetWorkBibliography($uuid: ID!) {
    work(uuid: $uuid) {
      bibliography {
        heading
        label
        entries {
          uuid
          label
          html
          workUuid
        }
      }
    }
  }
`);

/**
 * Get bibliography entries for a specific work.
 */
export async function getWorkBibliography({
  client,
  uuid,
}: {
  client: GraphQLClient;
  uuid: string;
}): Promise<BibliographyEntries> {
  try {
    const response = await client.request(GET_WORK_BIBLIOGRAPHY, { uuid });

    // The schema allows null where the domain type says optional; values pass
    // through unchanged.
    return (response.work?.bibliography ?? []) as BibliographyEntries;
  } catch (error) {
    console.error('Error fetching work bibliography:', error);
    return [];
  }
}
