import type { GraphQLClient } from '../graphql-client';
import { graphql } from '../generated';

const SEARCH_ENDNOTES = graphql(`
  query SearchEndnotes($uuid: ID!, $limit: Int, $filter: PassageFilter) {
    work(uuid: $uuid) {
      uuid
      passages(limit: $limit, filter: $filter) {
        nodes {
          uuid
          content
          label
          sort
        }
      }
    }
  }
`);

/** An endnote passage a search matched. */
export interface EndnoteSearchResult {
  uuid: string;
  label: string | null;
  content: string;
  sort: number;
}

/**
 * A work's endnotes whose label matches `label`, an ILIKE pattern such as
 * `n.5%`. Throws when the request fails.
 */
export async function searchEndnotes({
  client,
  uuid,
  label,
  limit,
}: {
  client: GraphQLClient;
  uuid: string;
  label: string;
  limit?: number;
}): Promise<EndnoteSearchResult[]> {
  const response = await client.request(SEARCH_ENDNOTES, {
    uuid,
    limit,
    filter: { types: ['endnotes'], label },
  });

  return (response.work?.passages.nodes ?? []).map((node) => ({
    uuid: node.uuid,
    label: node.label ?? null,
    content: node.content,
    sort: node.sort,
  }));
}
