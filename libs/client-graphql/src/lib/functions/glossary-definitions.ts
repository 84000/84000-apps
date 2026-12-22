import type {
  GlossaryDefinition,
  GlossaryDefinitionOccurrence,
} from '@eightyfourthousand/data-access';
import { requestErrorMessage, type GraphQLClient } from '../graphql-client';
import { graphql } from '../generated';

const GET_GLOSSARY_DEFINITIONS = graphql(`
  query GetGlossaryDefinitions($workUuid: ID!) {
    glossaryDefinitions(workUuid: $workUuid) {
      uuid
      name
      definition
    }
  }
`);

const REPLACE_IN_GLOSSARY_DEFINITIONS = graphql(`
  mutation ReplaceInGlossaryDefinitions(
    $workUuid: ID!
    $searchText: String!
    $replaceText: String!
    $occurrence: GlossaryDefinitionOccurrenceInput
  ) {
    replaceInGlossaryDefinitions(
      workUuid: $workUuid
      searchText: $searchText
      replaceText: $replaceText
      occurrence: $occurrence
    ) {
      success
      error
      stale
      outcomeUnknown
      replacedOccurrenceCount
      entries {
        uuid
        definition
      }
    }
  }
`);

/** An entry's own definition as stored after a replace; null when no text is left. */
export type ReplacedGlossaryDefinition = {
  uuid: string;
  definition?: string | null;
};

/** What a replace in glossary definitions did. */
export type ReplaceInGlossaryDefinitionsResult = {
  success: boolean;
  error?: string | null;
  /** A definition changed, or its entry went, since it was read. */
  stale: boolean;
  /** The definitions may have been written although the replace failed. */
  outcomeUnknown: boolean;
  replacedOccurrenceCount: number;
  entries: ReplacedGlossaryDefinition[];
};

/**
 * The stored definition of every entry of a work's draft glossary that has
 * one, ordered by name. Null when the read fails.
 */
export async function getGlossaryDefinitions({
  client,
  workUuid,
}: {
  client: GraphQLClient;
  workUuid: string;
}): Promise<GlossaryDefinition[] | null> {
  try {
    const response = await client.request(GET_GLOSSARY_DEFINITIONS, {
      workUuid,
    });
    return response.glossaryDefinitions ?? null;
  } catch (error) {
    console.error('Error reading glossary definitions:', error);
    return null;
  }
}

/**
 * Replaces text in a work's glossary definitions: every occurrence, or only
 * the one given. A request that gets no answer comes back as a failure whose
 * outcome is unknown.
 */
export async function replaceInGlossaryDefinitions({
  client,
  ...variables
}: {
  client: GraphQLClient;
  workUuid: string;
  searchText: string;
  replaceText: string;
  occurrence?: GlossaryDefinitionOccurrence;
}): Promise<ReplaceInGlossaryDefinitionsResult> {
  try {
    const response = await client.request(
      REPLACE_IN_GLOSSARY_DEFINITIONS,
      variables,
    );
    return response.replaceInGlossaryDefinitions;
  } catch (error) {
    console.error('Error replacing in glossary definitions:', error);
    return {
      success: false,
      error: requestErrorMessage(error),
      stale: false,
      outcomeUnknown: true,
      replacedOccurrenceCount: 0,
      entries: [],
    };
  }
}
