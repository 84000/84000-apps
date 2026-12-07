import type { GraphQLClient } from '../graphql-client';
import { graphql } from '../generated';
import { commentsFromGraphQL } from '../mappers';
import type { CommentAnchor, PassageComments } from './get-passage-comments';

/** The `type` a bibliography entry's comments carry. */
export const BIBLIOGRAPHY_COMMENTS_TYPE = 'bibliography';

const GET_BIBLIOGRAPHY_COMMENTS = graphql(`
  query GetBibliographyComments($uuid: ID!) {
    work(uuid: $uuid) {
      uuid
      bibliographyComments {
        uuid
        label
        anchors {
          uuid
          comment
          start
          end
        }
        comments {
          ...CommentThreadFields
        }
        unanchoredComments {
          ...CommentThreadFields
        }
      }
    }
  }
`);

/** An entry's comment marks, by the thread each points at. */
export const entryAnchorsByThread = (
  entryUuid: string,
  anchors: { uuid: string; comment: string; start: number; end: number }[],
): Map<string, CommentAnchor[]> => {
  const byThread = new Map<string, CommentAnchor[]>();
  for (const { comment, ...anchor } of anchors) {
    const placed = byThread.get(comment) ?? [];
    placed.push({ ...anchor, passageUuid: entryUuid });
    byThread.set(comment, placed);
  }
  return byThread;
};

/**
 * Comment threads on a work's bibliography, by entry in bibliography order.
 *
 * Shaped like a passage's so the comments panel lists both alike: `passageUuid`
 * is the entry's uuid, `type` is `bibliography`, and `sort` is its place in the
 * bibliography.
 */
export async function getBibliographyComments({
  client,
  workUuid,
}: {
  client: GraphQLClient;
  workUuid: string;
}): Promise<PassageComments[]> {
  try {
    const response = await client.request(GET_BIBLIOGRAPHY_COMMENTS, {
      uuid: workUuid,
    });

    const entries = response.work?.bibliographyComments ?? [];

    return entries.map((entry, sort) => {
      const byThread = entryAnchorsByThread(entry.uuid, entry.anchors);
      return {
        passageUuid: entry.uuid,
        label: entry.label ?? '',
        type: BIBLIOGRAPHY_COMMENTS_TYPE,
        sort,
        anchored: commentsFromGraphQL(entry.comments).map((thread) => ({
          thread,
          anchors: byThread.get(thread.uuid) ?? [],
        })),
        unanchored: commentsFromGraphQL(entry.unanchoredComments),
      };
    });
  } catch (error) {
    console.error('Error fetching bibliography comments:', error);
    return [];
  }
}
