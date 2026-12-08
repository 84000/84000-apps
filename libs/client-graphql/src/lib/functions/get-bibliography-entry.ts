import type { GraphQLClient } from '../graphql-client';
import { graphql } from '../generated';
import type { BibliographyEntryItem } from '@eightyfourthousand/data-access';

const GET_BIBLIOGRAPHY_ENTRY = graphql(`
  query GetBibliographyEntry($uuid: ID!) {
    bibliographyEntry(uuid: $uuid) {
      uuid
      html
      workUuid
    }
  }
`);

/**
 * Get a single bibliography entry by UUID.
 */
export async function getBibliographyEntry({
  client,
  uuid,
}: {
  client: GraphQLClient;
  uuid: string;
}): Promise<BibliographyEntryItem | null> {
  try {
    const response = await client.request(GET_BIBLIOGRAPHY_ENTRY, { uuid });

    // The schema allows null where the domain type says optional; values pass
    // through unchanged.
    return response.bibliographyEntry as BibliographyEntryItem | null;
  } catch (error) {
    console.error('Error fetching bibliography entry:', error);
    return null;
  }
}
