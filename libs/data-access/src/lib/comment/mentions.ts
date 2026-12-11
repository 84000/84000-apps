import {
  commentFromDTO,
  normalizeCommentTag,
  type Comment,
  type CommentDTO,
  type CommentMention,
  type DataClient,
} from '../types';
import type { ContentSource } from '../content-source';
import { resolveToh } from '../publications';

/** Comment uuids per `get_comment_mentions` call. */
const UUID_BATCH_SIZE = 200;
/** Rows per request. PostgREST truncates a read at 1000 without an error. */
const PAGE_SIZE = 1000;

/** A row of `get_comment_mentions`. */
type CommentMentionRow = {
  comment_uuid: string;
  position: number;
  uuid: string | null;
  entity_uuid: string;
  link_type: string | null;
  work_uuid: string | null;
  toh: string | null;
  label: string | null;
};

/** A row of `get_mentioning_comments`: the comment and where it sits. */
type MentioningCommentRow = CommentDTO & {
  host_work_uuid: string | null;
  host_passage_uuid: string | null;
};

/** A comment that mentions a work, with the work and passage it sits on. */
export type MentioningComment = {
  comment: Comment;
  workUuid?: string;
  /** Absent for a bibliography or glossary comment. */
  passageUuid?: string;
};

const mentionFromRow = (row: CommentMentionRow): CommentMention => {
  const mention: CommentMention = {
    uuid: row.uuid ?? '',
    entity: row.entity_uuid,
    linkType: row.link_type ?? '',
    label: row.label ?? '',
  };
  if (row.work_uuid) mention.workUuid = row.work_uuid;
  if (row.toh) mention.toh = row.toh;
  return mention;
};

/**
 * The mentions each comment's body holds, in document order, keyed by comment
 * uuid. A comment without mentions is absent. Read from the body as stored, so
 * a comment written by any path reads the same. Null when a read fails.
 */
export const getCommentMentions = async ({
  client,
  commentUuids,
}: {
  client: DataClient;
  commentUuids: readonly string[];
}): Promise<Map<string, CommentMention[]> | null> => {
  const mentionsByComment = new Map<string, CommentMention[]>();

  for (let i = 0; i < commentUuids.length; i += UUID_BATCH_SIZE) {
    const batch = commentUuids.slice(i, i + UUID_BATCH_SIZE);
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const { data, error } = await client
        .rpc('get_comment_mentions', { p_comment_uuids: batch })
        .order('comment_uuid', { ascending: true })
        .order('position', { ascending: true })
        .range(offset, offset + PAGE_SIZE - 1);

      if (error) {
        console.error('Error reading comment mentions:', error);
        return null;
      }

      const page = (data ?? []) as CommentMentionRow[];
      for (const row of page) {
        const list = mentionsByComment.get(row.comment_uuid) ?? [];
        list.push(mentionFromRow(row));
        mentionsByComment.set(row.comment_uuid, list);
      }
      if (page.length < PAGE_SIZE) break;
    }
  }

  return mentionsByComment;
};

/** The works a Toh or work uuid names; both given, the works both name. */
const mentionedWorks = async (
  client: DataClient,
  workUuid?: string,
  toh?: string,
): Promise<string[]> => {
  if (!toh) return workUuid ? [workUuid] : [];

  const resolved = await resolveToh({ client, toh });
  const works = [...new Set(resolved.map((r) => r.workUuid))];
  return workUuid ? works.filter((uuid) => uuid === workUuid) : works;
};

const readMentioning = async (
  client: DataClient,
  workUuid: string,
  tag: string | null,
  resolved: boolean | undefined,
): Promise<MentioningCommentRow[] | null> => {
  const rows: MentioningCommentRow[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await client
      .rpc('get_mentioning_comments', {
        p_work_uuid: workUuid,
        p_tag: tag,
        p_resolved: resolved ?? null,
      })
      .order('created_at', { ascending: true })
      .order('uuid', { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);

    if (error) {
      console.error('Error reading mentioning comments:', error);
      return null;
    }

    const page = (data ?? []) as MentioningCommentRow[];
    rows.push(...page);
    if (page.length < PAGE_SIZE) return rows;
  }
};

/** How many direct replies each comment has, or null when the read fails. */
const replyCounts = async (
  client: DataClient,
  uuids: string[],
): Promise<Map<string, number> | null> => {
  const counts = new Map<string, number>();

  for (let i = 0; i < uuids.length; i += UUID_BATCH_SIZE) {
    const batch = uuids.slice(i, i + UUID_BATCH_SIZE);
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const { data, error } = await client
        .from('comments')
        .select('parent_uuid')
        .in('parent_uuid', batch)
        .order('uuid', { ascending: true })
        .range(offset, offset + PAGE_SIZE - 1);

      if (error) {
        console.error('Error counting comment replies:', error);
        return null;
      }

      const page = (data ?? []) as { parent_uuid: string | null }[];
      for (const { parent_uuid } of page) {
        if (parent_uuid) {
          counts.set(parent_uuid, (counts.get(parent_uuid) ?? 0) + 1);
        }
      }
      if (page.length < PAGE_SIZE) break;
    }
  }

  return counts;
};

/**
 * Every comment, root or reply, whose body mentions a work or anything in it
 * (a passage, folio, glossary entry or bibliography entry), oldest first, with
 * the work and passage it sits on.
 *
 * The work is named by `workUuid` or by `toh` in any usual spelling (`toh3887`,
 * `Toh 3887`, `3887`). `tag` filters on the comment's own tags; `resolved` on
 * its thread's state. Comments are draft-only, so this reads the draft unless
 * asked for `published`, which has none. An unknown Toh gives `[]`, and so
 * does a failed Toh lookup, which reads as unknown; null when any other read
 * fails.
 */
export const getCommentsMentioning = async ({
  client,
  workUuid,
  toh,
  tag,
  resolved,
  source = 'draft',
}: {
  client: DataClient;
  workUuid?: string;
  toh?: string;
  tag?: string;
  resolved?: boolean;
  source?: ContentSource;
}): Promise<MentioningComment[] | null> => {
  if (source === 'published') return [];

  const normalizedTag = tag === undefined ? null : normalizeCommentTag(tag);
  if (tag !== undefined && !normalizedTag) return [];

  const works = await mentionedWorks(client, workUuid, toh);
  const byUuid = new Map<string, MentioningCommentRow>();
  for (const work of works) {
    const rows = await readMentioning(client, work, normalizedTag, resolved);
    if (!rows) return null;
    for (const row of rows) byUuid.set(row.uuid, row);
  }
  if (byUuid.size === 0) return [];

  const counts = await replyCounts(client, [...byUuid.keys()]);
  if (!counts) return null;

  return [...byUuid.values()]
    .sort(
      (a, b) =>
        Date.parse(a.created_at) - Date.parse(b.created_at) ||
        a.uuid.localeCompare(b.uuid),
    )
    .map((row) => {
      const result: MentioningComment = {
        comment: {
          ...commentFromDTO(row),
          replyCount: counts.get(row.uuid) ?? 0,
        },
      };
      if (row.host_work_uuid) result.workUuid = row.host_work_uuid;
      if (row.host_passage_uuid) result.passageUuid = row.host_passage_uuid;
      return result;
    });
};
