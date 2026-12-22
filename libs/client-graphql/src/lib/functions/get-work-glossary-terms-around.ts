import type { GraphQLClient } from '../graphql-client';
import { graphql } from '../generated';
import type { GlossaryTermInstance } from '@eightyfourthousand/data-access';
import type { GlossaryTermsPage } from './get-work-glossary-terms';

const GET_WORK_GLOSSARY_TERMS_AROUND = graphql(`
  query GetWorkGlossaryTermsAround(
    $uuid: ID!
    $cursor: String!
    $limit: Int
    $withAttestations: Boolean
  ) {
    work(uuid: $uuid) {
      glossaryTerms(
        cursor: $cursor
        limit: $limit
        direction: AROUND
        withAttestations: $withAttestations
      ) {
        nodes {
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
        pageInfo {
          nextCursor
          prevCursor
          hasMoreAfter
          hasMoreBefore
        }
        totalCount
      }
    }
  }
`);

/**
 * Get glossary terms around a specific term UUID.
 * Used for navigating to a glossary entry that hasn't been loaded yet.
 */
export async function getWorkGlossaryTermsAround({
  client,
  uuid,
  termUuid,
  limit,
  withAttestations = false,
}: {
  client: GraphQLClient;
  uuid: string;
  termUuid: string;
  limit?: number;
  withAttestations?: boolean;
}): Promise<GlossaryTermsPage> {
  try {
    const response = await client.request(GET_WORK_GLOSSARY_TERMS_AROUND, {
      uuid,
      cursor: termUuid,
      limit,
      withAttestations,
    });

    if (!response.work) {
      return {
        terms: [],
        hasMoreAfter: false,
        hasMoreBefore: false,
        totalCount: 0,
      };
    }

    const { glossaryTerms } = response.work;

    return {
      // The schema allows null where the domain type says optional; values
      // pass through unchanged.
      terms: glossaryTerms.nodes as GlossaryTermInstance[],
      nextCursor: glossaryTerms.pageInfo.nextCursor ?? undefined,
      prevCursor: glossaryTerms.pageInfo.prevCursor ?? undefined,
      hasMoreAfter: glossaryTerms.pageInfo.hasMoreAfter,
      hasMoreBefore: glossaryTerms.pageInfo.hasMoreBefore,
      totalCount: glossaryTerms.totalCount,
    };
  } catch (error) {
    console.error('Error fetching glossary terms around:', error);
    return {
      terms: [],
      hasMoreAfter: false,
      hasMoreBefore: false,
      totalCount: 0,
    };
  }
}
