import type { GraphQLClient } from '../graphql-client';
import { graphql } from '../generated';

const GET_BROKEN_PASSAGE_REFERENCES = graphql(`
  query GetBrokenPassageReferences {
    brokenPassageReferences {
      kind
      uuid
      target
      workUuid
      toh
      passageUuid
      passageLabel
      startFolio
      endFolio
    }
  }
`);

/** A reference to a passage that no longer exists. */
export type BrokenPassageReferenceEntry = {
  kind: string;
  uuid: string;
  /** The missing passage. */
  target: string;
  workUuid?: string | null;
  toh?: string | null;
  /** The passage holding an endnote link. */
  passageUuid?: string | null;
  passageLabel?: string | null;
  startFolio?: string | null;
  endFolio?: string | null;
};

/**
 * Every alignment and endnote link, across the library, whose passage no
 * longer exists. Null when the read fails.
 */
export async function getBrokenPassageReferences({
  client,
}: {
  client: GraphQLClient;
}): Promise<BrokenPassageReferenceEntry[] | null> {
  try {
    const response = await client.request(GET_BROKEN_PASSAGE_REFERENCES);
    return response.brokenPassageReferences ?? null;
  } catch (error) {
    console.error('Error fetching broken passage references:', error);
    return null;
  }
}
