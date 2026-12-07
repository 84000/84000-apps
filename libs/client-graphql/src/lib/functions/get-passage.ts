import type { GraphQLClient } from '../graphql-client';
import { graphql } from '../generated';
import type { Passage } from '@eightyfourthousand/data-access';
import { passageFromGraphQL } from '../mappers';

graphql(`
  fragment AnnotationFields on Annotation {
    uuid
    type
    start
    end
    metadata
  }
`);

graphql(`
  fragment AlignmentFields on Alignment {
    folioUuid
    toh
    tibetan
    folioNumber
    volumeNumber
  }
`);

graphql(`
  fragment PassageFields on Passage {
    uuid
    workUuid
    content
    label
    sort
    type
    xmlId
  }
`);

graphql(`
  fragment PassageWithAnnotations on Passage {
    ...PassageFields
    annotations {
      ...AnnotationFields
    }
    alignments {
      ...AlignmentFields
    }
  }
`);

const GET_PASSAGE = graphql(`
  query GetPassage($uuid: ID, $xmlId: String) {
    passage(uuid: $uuid, xmlId: $xmlId) {
      ...PassageWithAnnotations
    }
  }
`);

/**
 * Get a single passage by UUID or XML ID.
 */
export async function getPassage({
  client,
  uuid,
  xmlId,
}: {
  client: GraphQLClient;
  uuid?: string;
  xmlId?: string;
}): Promise<Passage | undefined> {
  try {
    const response = await client.request(GET_PASSAGE, {
      uuid,
      xmlId,
    });

    if (!response.passage) {
      return undefined;
    }

    return passageFromGraphQL(response.passage);
  } catch (error) {
    console.error('Error fetching passage:', error);
    return undefined;
  }
}
