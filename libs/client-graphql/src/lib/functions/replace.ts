import type { GraphQLClient } from '../graphql-client';
import { graphql } from '../generated';
import type { TranslationEditorContentItem } from '@eightyfourthousand/data-access';

export type ReplaceType = 'PASSAGE';

export interface ReplacedPassage {
  json?: TranslationEditorContentItem | null;
  uuid: string;
}

const REPLACE_MUTATION = graphql(`
  mutation Replace(
    $searchText: String!
    $replaceText: String!
    $targetUuids: [ID!]!
    $type: ReplaceType
    $occurrenceIndex: Int
    $cursorPassageUuid: ID
    $cursorStart: Int
    $useRegex: Boolean
  ) {
    replace(
      searchText: $searchText
      replaceText: $replaceText
      targetUuids: $targetUuids
      type: $type
      occurrenceIndex: $occurrenceIndex
      cursorPassageUuid: $cursorPassageUuid
      cursorStart: $cursorStart
      useRegex: $useRegex
    ) {
      success
      updatedCount
      replacedOccurrenceCount
      updatedAnnotationCount
      deletedAnnotationCount
      nextPassageUuid
      nextOccurrenceStart
      error
      passages {
        uuid
        json
      }
    }
  }
`);

export const replace = async ({
  client,
  cursorPassageUuid,
  cursorStart,
  occurrenceIndex,
  replaceText,
  searchText,
  targetUuids,
  type = 'PASSAGE',
  useRegex,
}: {
  client: GraphQLClient;
  occurrenceIndex?: number;
  replaceText: string;
  searchText: string;
  cursorPassageUuid?: string;
  cursorStart?: number;
  targetUuids: string[];
  type?: ReplaceType;
  useRegex?: boolean;
}): Promise<{
  deletedAnnotationCount: number;
  error?: string | null;
  nextOccurrenceStart?: number | null;
  nextPassageUuid?: string | null;
  passages: ReplacedPassage[];
  replacedOccurrenceCount: number;
  success: boolean;
  updatedAnnotationCount: number;
  updatedCount: number;
}> => {
  const response = await client.request(REPLACE_MUTATION, {
    searchText,
    replaceText,
    targetUuids,
    type,
    occurrenceIndex,
    cursorPassageUuid,
    cursorStart,
    useRegex,
  });

  return response.replace;
};
