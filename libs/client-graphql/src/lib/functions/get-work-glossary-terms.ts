import type { GraphQLClient } from '../graphql-client';
import { graphql } from '../generated';
import type {
  GlossaryTermInstance,
  PaginationDirection,
} from '@eightyfourthousand/data-access';

const GET_WORK_GLOSSARY_TERMS = graphql(`
  query GetWorkGlossaryTerms(
    $uuid: ID!
    $cursor: String
    $limit: Int
    $direction: PaginationDirection
    $withAttestations: Boolean
  ) {
    work(uuid: $uuid) {
      glossaryTerms(
        cursor: $cursor
        limit: $limit
        direction: $direction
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
 * Result of fetching glossary terms with pagination info
 */
export type GlossaryTermsPage = {
  terms: GlossaryTermInstance[];
  nextCursor?: string;
  prevCursor?: string;
  hasMoreAfter: boolean;
  hasMoreBefore: boolean;
  totalCount: number;
};

/**
 * Map internal pagination direction to GraphQL enum
 */
function mapDirection(
  direction?: PaginationDirection,
): 'FORWARD' | 'BACKWARD' | undefined {
  if (!direction) return undefined;
  return direction === 'forward' ? 'FORWARD' : 'BACKWARD';
}

/**
 * Get paginated glossary terms for a work.
 */
export async function getWorkGlossaryTerms({
  client,
  uuid,
  cursor,
  limit = 50,
  direction,
  withAttestations = false,
}: {
  client: GraphQLClient;
  uuid: string;
  cursor?: string;
  limit?: number;
  direction?: PaginationDirection;
  withAttestations?: boolean;
}): Promise<GlossaryTermsPage> {
  try {
    const response = await client.request(GET_WORK_GLOSSARY_TERMS, {
      uuid,
      cursor,
      limit,
      direction: mapDirection(direction),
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
    console.error('Error fetching work glossary terms:', error);
    return {
      terms: [],
      hasMoreAfter: false,
      hasMoreBefore: false,
      totalCount: 0,
    };
  }
}
