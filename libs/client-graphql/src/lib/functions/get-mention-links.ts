import type {
  InvalidLink,
  InvalidLinkReason,
} from '@eightyfourthousand/data-access';
import type { GraphQLClient } from '../graphql-client';
import { graphql } from '../generated';

const GET_TARGET_PUBLISHED_COUNTS = graphql(`
  query GetTargetPublishedCounts {
    targetPublishedCounts {
      workUuid
      count
    }
  }
`);

const GET_INVALID_LINKS = graphql(`
  query GetInvalidLinks($refresh: Boolean) {
    invalidLinks(refresh: $refresh) {
      checked
      checkedAt
      links {
        annotationUuid
        annotationType
        work {
          uuid
          toh
          title
        }
        passageUuid
        passageLabel
        linkText
        target {
          linkType
          uuid
          toh
          href
        }
        reason
      }
    }
  }
`);

/** The invalid links one library-wide check found, and when it ran. */
export type InvalidLinksResult = {
  links: InvalidLink[];
  checked: number;
  checkedAt: string;
};

/**
 * How many open pending comments in each work mention a work that is now
 * published, keyed by work uuid. Null when the read fails.
 */
export async function getTargetPublishedCounts({
  client,
}: {
  client: GraphQLClient;
}): Promise<Record<string, number> | null> {
  try {
    const response = await client.request(GET_TARGET_PUBLISHED_COUNTS);
    return Object.fromEntries(
      response.targetPublishedCounts.map(({ workUuid, count }) => [
        workUuid,
        count,
      ]),
    );
  } catch (error) {
    console.error('Error fetching target-published counts:', error);
    return null;
  }
}

/**
 * The library's invalid links, from a check the server keeps for about an
 * hour; `refresh` runs it again. Null when the read fails.
 */
export async function getInvalidLinkReport({
  client,
  refresh = false,
}: {
  client: GraphQLClient;
  refresh?: boolean;
}): Promise<InvalidLinksResult | null> {
  try {
    const response = await client.request(GET_INVALID_LINKS, { refresh });
    const { links, checked, checkedAt } = response.invalidLinks;
    return {
      checked,
      checkedAt,
      links: links.map((link) => ({
        ...link,
        reason: link.reason as InvalidLinkReason,
      })),
    };
  } catch (error) {
    console.error('Error fetching invalid links:', error);
    return null;
  }
}
