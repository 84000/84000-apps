import type { GraphQLClient } from '../graphql-client';
import { graphql } from '../generated';

const CREATE_COMMENT_ANCHOR_MUTATION = graphql(`
  mutation CreateCommentAnchor($input: CreateCommentAnchorInput!) {
    createCommentAnchor(input: $input) {
      success
      error
      anchor {
        annotationUuid
        passageUuid
        passageLabel
        start
        end
        text
      }
    }
  }
`);

export type CreateCommentAnchorResult = {
  success: boolean;
  anchor?: {
    annotationUuid: string;
    passageUuid: string;
    passageLabel: string | null;
    start: number;
    end: number;
    text: string;
  };
  error?: string;
};

/**
 * Anchor an existing comment thread root onto a UTF-16 range of a passage.
 * Requires editor.read permission.
 */
export const createCommentAnchor = async ({
  client,
  commentUuid,
  passageUuid,
  start,
  end,
  toh,
}: {
  client: GraphQLClient;
  commentUuid: string;
  passageUuid: string;
  start: number;
  end: number;
  toh?: string | null;
}): Promise<CreateCommentAnchorResult> => {
  const response = await client.request(CREATE_COMMENT_ANCHOR_MUTATION, {
    input: { commentUuid, passageUuid, start, end, toh: toh ?? null },
  });

  const result = response.createCommentAnchor;
  return {
    success: result.success,
    ...(result.anchor
      ? {
          anchor: {
            annotationUuid: result.anchor.annotationUuid,
            passageUuid: result.anchor.passageUuid,
            passageLabel: result.anchor.passageLabel ?? null,
            start: result.anchor.start,
            end: result.anchor.end,
            text: result.anchor.text,
          },
        }
      : {}),
    ...(result.error ? { error: result.error } : {}),
  };
};
