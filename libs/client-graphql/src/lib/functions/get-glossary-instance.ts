import type { GraphQLClient } from '../graphql-client';
import { graphql } from '../generated';
import type { GlossaryTermInstance } from '@eightyfourthousand/data-access';

const GET_GLOSSARY_INSTANCE = graphql(`
  query GetGlossaryInstance($uuid: ID!) {
    glossaryInstance(uuid: $uuid) {
      uuid
      authority
      definition
      termNumber
      names {
        english
        tibetan
        sanskrit
        pali
        chinese
        wylie
        alternatives
        reconstructedSanskrit
      }
    }
  }
`);

/**
 * Get a single glossary instance by UUID.
 */
export async function getGlossaryInstance({
  client,
  uuid,
}: {
  client: GraphQLClient;
  uuid: string;
}): Promise<GlossaryTermInstance | null> {
  try {
    const response = await client.request(GET_GLOSSARY_INSTANCE, { uuid });

    // The schema allows null where the domain type says optional; values pass
    // through unchanged.
    return response.glossaryInstance as GlossaryTermInstance | null;
  } catch (error) {
    console.error('Error fetching glossary instance:', error);
    return null;
  }
}
