import type { GraphQLClient } from '../graphql-client';
import { graphql } from '../generated';

const SEARCH_WORK_GLOSSARY_TERMS = graphql(`
  query SearchWorkGlossaryTerms(
    $uuid: ID!
    $query: String!
    $limit: Int
    $withAttestations: Boolean
  ) {
    work(uuid: $uuid) {
      uuid
      searchGlossaryTerms(
        query: $query
        limit: $limit
        withAttestations: $withAttestations
      ) {
        uuid
        authority
        termNumber
        names {
          english
        }
      }
    }
  }
`);

export type GlossaryTermSearchResult = {
  uuid: string;
  authority: string;
  termNumber: number;
  names: {
    english: string | null;
  };
};

export async function searchWorkGlossaryTerms({
  client,
  uuid,
  query,
  limit = 20,
  withAttestations = false,
}: {
  client: GraphQLClient;
  uuid: string;
  query: string;
  limit?: number;
  withAttestations?: boolean;
}): Promise<GlossaryTermSearchResult[]> {
  try {
    const response = await client.request(SEARCH_WORK_GLOSSARY_TERMS, {
      uuid,
      query,
      limit,
      withAttestations,
    });

    return response.work?.searchGlossaryTerms ?? [];
  } catch (error) {
    console.error(`Failed to search work glossary terms: ${error}`);
    return [];
  }
}
