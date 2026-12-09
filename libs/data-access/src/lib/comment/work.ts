import type { CommentDTO, CommentEntityType, DataClient } from '../types';
import { DEFAULT_CONTENT_SOURCE, type ContentSource } from '../content-source';
import { getCommentAnchorPassageUuids } from './anchors';
import { rootUuidOf } from './rows';

const PAGE_SIZE = 1000;

/** A comment as `get_work_comments` returns it: placed, without its body. */
type WorkCommentRow = Pick<
  CommentDTO,
  | 'uuid'
  | 'parent_uuid'
  | 'entity_uuid'
  | 'entity_type'
  | 'created_at'
  | 'resolved_at'
  | 'tags'
>;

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

  const rows: WorkCommentRow[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await client
      .rpc('get_work_comments', { p_work_uuid: workUuid })
      .order('created_at', { ascending: true })
      .order('uuid', { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);

    if (error) {
      console.error('Error reading work comments:', error);
      return null;
    }

    const page = (data ?? []) as WorkCommentRow[];
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
  }

  const byUuid = new Map(rows.map((row) => [row.uuid, row]));
  const tagsByRoot = new Map<string, Set<string>>();

  for (const row of rows) {
    const root = rootUuidOf(row.uuid, byUuid);
    if (!root) continue;
    const tags = tagsByRoot.get(root) ?? new Set<string>();
    (row.tags ?? []).forEach((tag) => tags.add(tag));
    tagsByRoot.set(root, tags);
  }

  const roots = rows.filter((row) => !row.parent_uuid);
  const anchors = await getCommentAnchorPassageUuids({
    client,
    commentUuids: roots
      .filter((row) => row.entity_type === 'passage')
      .map((row) => row.uuid),
    source,
  });
  if (!anchors) return null;

  return roots.map((row) => {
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
      tags: [...(tagsByRoot.get(row.uuid) ?? [])].sort(),
      ...(row.resolved_at ? { resolvedAt: row.resolved_at } : {}),
    };
  });
};
