import type { CommentEntityType, DataClient } from '../types';
import { DEFAULT_CONTENT_SOURCE, type ContentSource } from '../content-source';
import { getCommentAnchorPassageUuids } from './anchors';
import { readWorkCommentGroups } from './rows';

/** One comment thread in a work: where it sits and what it carries. */
export type WorkCommentThread = {
  /** The thread's root comment. */
  threadUuid: string;
  /** What the thread was written on. */
  entityType: CommentEntityType;
  /** The passage, bibliography row or glossary entry it was written on. */
  entityUuid: string;
  /**
   * The passages anchoring the thread, or the one it was written on when
   * nothing anchors it. Empty for a bibliography or glossary thread, whose
   * marks sit in the entry and are read with it.
   */
  passageUuids: string[];
  /** Whether comment marks on passages place it, as `passageUuids` then says. */
  anchored: boolean;
  /** Every tag on the thread, root and replies, sorted. */
  tags: string[];
  /** When the thread was resolved, ISO 8601. */
  resolvedAt?: string;
};

/**
 * Every comment thread in one work, oldest first: where each sits, its tags
 * and whether it is resolved. Bodies are not returned; read them per place.
 * Empty for a `published` content source. Null when a read fails.
 */
export const getWorkCommentThreads = async ({
  client,
  workUuid,
  source = DEFAULT_CONTENT_SOURCE,
}: {
  client: DataClient;
  workUuid: string;
  source?: ContentSource;
}): Promise<WorkCommentThread[] | null> => {
  if (source === 'published') return [];

  const groups = await readWorkCommentGroups(client, workUuid);
  if (!groups) return null;

  const anchors = await getCommentAnchorPassageUuids({
    client,
    commentUuids: groups
      .filter(({ root }) => root.entity_type === 'passage')
      .map(({ root }) => root.uuid),
    source,
  });
  if (!anchors) return null;

  return groups.map(({ root: row, tags }) => {
    const anchored = anchors.get(row.uuid);
    const passageUuids =
      row.entity_type !== 'passage'
        ? []
        : anchored?.length
          ? anchored
          : [row.entity_uuid];

    return {
      threadUuid: row.uuid,
      entityType: row.entity_type,
      entityUuid: row.entity_uuid,
      passageUuids,
      anchored: !!anchored?.length,
      tags: [...tags].sort(),
      ...(row.resolved_at ? { resolvedAt: row.resolved_at } : {}),
    };
  });
};
