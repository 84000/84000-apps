import {
  COMMENT_MENTION_COLUMNS,
  commentFromDTO,
  commentMentionFromDTO,
  normalizeCommentMentionFolio,
  normalizeCommentTag,
  normalizeToh,
  type Comment,
  type CommentDTO,
  type CommentMention,
  type CommentMentionDTO,
  type CommentMentionInput,
  type DataClient,
} from '../types';
import { DEFAULT_CONTENT_SOURCE, type ContentSource } from '../content-source';

const UUID_BATCH_SIZE = 200;
const PAGE_SIZE = 1000;

/** A comment that mentions a work, with the work and passage it sits on. */
export type MentioningComment = {
  /** The comment, its mentions included. */
  comment: Comment;
  /** Absent only when its passage is gone and no comment mark places it. */
  workUuid?: string;
  /** Absent for a bibliography or glossary comment. */
  passageUuid?: string;
};

type MentioningCommentRow = CommentDTO & {
  host_work_uuid: string | null;
  host_passage_uuid: string | null;
};

/**
 * Mentions as the database functions take them, Toh and folio normalized, or
 * why one cannot be stored.
 */
export const commentMentionsPayload = (
  mentions: readonly CommentMentionInput[],
): { payload: Record<string, string>[] } | { error: string } => {
  const payload: Record<string, string>[] = [];

  for (const mention of mentions) {
    const item: Record<string, string> = { work_uuid: mention.workUuid };

    if (mention.toh) {
      const toh = normalizeToh(mention.toh);
      if (!toh) return { error: `Not a Toh: ${mention.toh}` };
      item['toh'] = toh;
    }
    if (mention.folio?.trim()) {
      const folio = normalizeCommentMentionFolio(mention.folio);
      if (!folio) return { error: `Not a folio: ${mention.folio}` };
      item['folio'] = folio;
    }
    if (mention.passageUuid) item['passage_uuid'] = mention.passageUuid;
    if (item['folio'] && item['passage_uuid']) {
      return { error: 'A mention narrows to a folio or a passage, not both' };
    }

    payload.push(item);
  }

  return { payload };
};

/**
 * The mentions of each comment, in order, keyed by comment uuid. A comment
 * with none is absent. Null when the read fails.
 */
export const getCommentMentions = async ({
  client,
  commentUuids,
}: {
  client: DataClient;
  commentUuids: readonly string[];
}): Promise<Map<string, CommentMention[]> | null> => {
  const byComment = new Map<string, CommentMention[]>();

  for (let i = 0; i < commentUuids.length; i += UUID_BATCH_SIZE) {
    const batch = commentUuids.slice(i, i + UUID_BATCH_SIZE) as string[];
    let offset = 0;
    let hasMore = true;

    while (hasMore) {
      const { data, error } = await client
        .from('comment_mentions')
        .select(COMMENT_MENTION_COLUMNS)
        .in('comment_uuid', batch)
        .order('comment_uuid', { ascending: true })
        .order('position', { ascending: true })
        .range(offset, offset + PAGE_SIZE - 1);

      if (error) {
        console.error('Error reading comment mentions:', error);
        return null;
      }

      for (const row of (data ?? []) as unknown as CommentMentionDTO[]) {
        const mentions = byComment.get(row.comment_uuid);
        const mention = commentMentionFromDTO(row);
        if (mentions) {
          mentions.push(mention);
        } else {
          byComment.set(row.comment_uuid, [mention]);
        }
      }

      hasMore = (data?.length ?? 0) === PAGE_SIZE;
      offset += PAGE_SIZE;
    }
  }

  return byComment;
};

/**
 * The one work a Toh names, through `work_toh`: undefined when it names none
 * (or several), null when the read fails.
 */
const workUuidOfToh = async (
  client: DataClient,
  toh: string,
): Promise<string | null | undefined> => {
  const normalized = normalizeToh(toh);
  if (!normalized) return undefined;

  const { data, error } = await client
    .from('work_toh')
    .select('work_uuid')
    .eq('toh_clean', normalized);

  if (error) {
    console.error('Error resolving Toh for comment mentions:', error);
    return null;
  }

  const works = new Set((data ?? []).map(({ work_uuid }) => work_uuid));
  return works.size === 1 ? [...works][0] : undefined;
};

/**
 * Every comment, across the library, that mentions a work, oldest first,
 * each with its mentions and the work and passage it sits on.
 *
 * The work is given by uuid or by any of its Tohs (`toh3887`, `Toh 3887`,
 * `3887`); a Toh that names no work finds nothing. `tag` keeps comments
 * carrying it; `resolved` keeps comments whose thread is (or is not)
 * resolved. Empty for a `published` source, since comments are draft-only;
 * null when a read fails.
 */
export const getCommentsMentioning = async ({
  client,
  workUuid,
  toh,
  tag,
  resolved,
  source = DEFAULT_CONTENT_SOURCE,
}: {
  client: DataClient;
  workUuid?: string;
  toh?: string;
  tag?: string;
  resolved?: boolean;
  source?: ContentSource;
}): Promise<MentioningComment[] | null> => {
  if (source === 'published') return [];

  let target = workUuid;
  if (!target && toh) {
    const resolvedWork = await workUuidOfToh(client, toh);
    if (resolvedWork === null) return null;
    target = resolvedWork;
  }
  if (!target) return [];

  const normalizedTag = tag === undefined ? null : normalizeCommentTag(tag);
  if (tag !== undefined && !normalizedTag) return [];

  const rows: MentioningCommentRow[] = [];
  let offset = 0;
  let hasMore = true;

  while (hasMore) {
    const { data, error } = await client
      .rpc('get_mentioning_comments', {
        p_work_uuid: target,
        p_tag: normalizedTag,
        p_resolved: resolved ?? null,
      })
      .order('created_at', { ascending: true })
      .order('uuid', { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);

    if (error) {
      console.error('Error reading comments mentioning a work:', error);
      return null;
    }

    const page = (data ?? []) as unknown as MentioningCommentRow[];
    rows.push(...page);
    hasMore = page.length === PAGE_SIZE;
    offset += PAGE_SIZE;
  }

  const mentions = await getCommentMentions({
    client,
    commentUuids: rows.map((row) => row.uuid),
  });
  if (!mentions) return null;

  return rows.map((row) => {
    const result: MentioningComment = {
      comment: {
        ...commentFromDTO(row),
        mentions: mentions.get(row.uuid) ?? [],
      },
    };
    if (row.host_work_uuid) result.workUuid = row.host_work_uuid;
    if (row.host_passage_uuid) result.passageUuid = row.host_passage_uuid;
    return result;
  });
};
