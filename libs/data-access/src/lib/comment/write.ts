import {
  isCommentEntityType,
  MAX_COMMENT_TAG_LENGTH,
  normalizeCommentTag,
  commentFromDTO,
  type Comment,
  type CommentDTO,
  type CommentEntityType,
  type CommentMentionInput,
  type DataClient,
} from '../types';
import { COMMENT_ALLOWLIST, htmlHasText, sanitizeHtml } from '../html';
import { commentMentionsPayload, getCommentMentions } from './mentions';
import { readCommentRows, rootUuidOf } from './rows';
import { getCommentThreadByUuid } from './threads';

/** The outcome of a comment write. `comment` carries the saved row on success. */
export type CommentWriteResult = {
  success: boolean;
  comment?: Comment;
  error?: string;
};

/**
 * The outcome of a comment delete. `deletedUuids` names the target and every
 * reply that cascaded with it, so a client can drop them all without refetching.
 */
export type CommentDeleteResult = {
  success: boolean;
  deletedUuids: string[];
  error?: string;
};

/**
 * The table holding each commentable entity. `comments.entity_uuid` is
 * deliberately not a foreign key, so this is the only thing checking that a
 * thread hangs off something that exists.
 */
const ENTITY_TABLES: Record<CommentEntityType, string> = {
  passage: 'passages',
  bibliography: 'bibliographies',
  glossary: 'glossaries',
};

/**
 * An RLS-blocked UPDATE or DELETE succeeds with zero rows and no error, so a
 * write that only checks `error` reports a refusal as a save. Every write here
 * asks for its rows back and treats an empty result as a refusal.
 */
const REFUSED =
  'Write was refused. You may not have permission to change this comment.';

const EMPTY = 'Comment cannot be empty';

/**
 * A comment body as it is stored: an HTML fragment, reduced to what a comment
 * may hold.
 *
 * Applied here rather than in a resolver because this is the narrowest point
 * every writer passes through — the GraphQL mutations and the MCP server,
 * which does not go through GraphQL at all. A body that is nothing but markup
 * we refuse sanitizes to nothing, which is empty: refused unless the comment
 * has a mention, which is then the whole of it.
 */
const commentBody = (content: string, hasMentions: boolean): string | null => {
  const html = sanitizeHtml({ html: content, allowlist: COMMENT_ALLOWLIST });
  if (htmlHasText(html)) return html;
  return hasMentions ? '' : null;
};

/** The body and mentions of a write, validated, or why they cannot be stored. */
const commentWrite = (
  content: string,
  mentions: readonly CommentMentionInput[] | undefined,
  hasMentions: boolean,
):
  | { body: string; mentions: Record<string, string>[] | null }
  | { error: string } => {
  const payload = mentions ? commentMentionsPayload(mentions) : null;
  if (payload && 'error' in payload) return payload;

  const body = commentBody(content, hasMentions);
  if (body === null) return { error: EMPTY };

  return { body, mentions: payload?.payload ?? null };
};

/**
 * The error a comment write function raised, as a client should read it. An
 * RLS refusal raises `42501`.
 */
const rpcFailure = (
  error: { code?: string; message: string },
  action: string,
): CommentWriteResult => {
  console.error(`Error ${action}:`, error);
  return failure(error.code === '42501' ? REFUSED : error.message);
};

/** A comment just inserted, which has no replies yet, with its mentions. */
const readInserted = async (
  client: DataClient,
  uuid: string,
): Promise<CommentWriteResult> => {
  const [{ row }, mentions] = await Promise.all([
    readComment(client, uuid),
    getCommentMentions({ client, commentUuids: [uuid] }),
  ]);

  if (!row) {
    console.error(`Saved comment ${uuid} could not be read back`);
    return { success: true };
  }

  return {
    success: true,
    comment: {
      ...commentFromDTO(row),
      replyCount: 0,
      mentions: mentions?.get(uuid) ?? [],
    },
  };
};

const failure = (error: string): CommentWriteResult => ({
  success: false,
  error,
});

/** Reads one comment row. Distinguishes a read failure from a missing row. */
const readComment = async (
  client: DataClient,
  uuid: string,
): Promise<{ row?: CommentDTO; error?: string }> => {
  const rows = await readCommentRows(client, 'uuid', [uuid]);
  if (!rows) return { error: 'Failed to read comment' };

  const [row] = rows;
  return row ? { row } : {};
};

/**
 * The written comment in the shape a thread read produces, so a client can drop
 * it straight into a panel. Only writes that can touch a comment with replies
 * need it — an insert returns a comment that has none by definition.
 *
 * The write has already landed by this point, so a failed read back is still a
 * success; the caller refetches to see it.
 */
const readWritten = async (
  client: DataClient,
  uuid: string,
): Promise<CommentWriteResult> => {
  const [comment, mentions] = await Promise.all([
    getCommentThreadByUuid({
      client,
      uuid,
      // Comments are draft-only, and the read defaults to the published snapshot.
      source: 'draft',
    }),
    // Read with the write, so a reader caching mentions per request never
    // answers with the ones this write replaced.
    getCommentMentions({ client, commentUuids: [uuid] }),
  ]);

  if (!comment) {
    console.error(`Saved comment ${uuid} could not be read back`);
    return { success: true };
  }

  return {
    success: true,
    comment: mentions
      ? { ...comment, mentions: mentions.get(uuid) ?? [] }
      : comment,
  };
};

/**
 * Starts a thread on an entity.
 *
 * `userUuid` is the session's user, never an input: the insert policy binds
 * `user_uuid` to `auth.uid()`, so nobody writes under another name.
 */
export const createComment = async ({
  client,
  entityUuid,
  entityType,
  content,
  userUuid,
  mentions,
}: {
  client: DataClient;
  entityUuid: string;
  entityType: string;
  content: string;
  userUuid: string;
  /** Works the comment refers to, in order. */
  mentions?: readonly CommentMentionInput[];
}): Promise<CommentWriteResult> => {
  if (!isCommentEntityType(entityType)) {
    return failure(`Unknown comment entity type: ${entityType}`);
  }

  const write = commentWrite(content, mentions, !!mentions?.length);
  if ('error' in write) return failure(write.error);

  const { data: entity, error: entityError } = await client
    .from(ENTITY_TABLES[entityType])
    .select('uuid')
    .eq('uuid', entityUuid)
    .maybeSingle();

  if (entityError) {
    console.error('Error validating comment entity:', entityError);
    return failure(entityError.message);
  }
  if (!entity) {
    return failure(`No ${entityType} found for ${entityUuid}`);
  }

  const { data, error } = await client.rpc('create_comment', {
    p_entity_uuid: entityUuid,
    p_entity_type: entityType,
    p_content: write.body,
    p_user_uuid: userUuid,
    p_mentions: write.mentions ?? [],
  });

  if (error || !data) {
    return rpcFailure(
      error ?? { message: 'Failed to create comment' },
      'creating comment',
    );
  }

  return readInserted(client, data as string);
};

/**
 * Adds a reply to an existing comment.
 *
 * Scope is inherited from the parent rather than taken from the caller: a reply
 * filed under a different `entity_uuid` than its thread is absent from the set
 * a reader fetches, so it never appears and nothing logs.
 */
export const replyToComment = async ({
  client,
  parentUuid,
  content,
  userUuid,
  mentions,
}: {
  client: DataClient;
  parentUuid: string;
  content: string;
  userUuid: string;
  /** Works the reply refers to, in order. */
  mentions?: readonly CommentMentionInput[];
}): Promise<CommentWriteResult> => {
  const write = commentWrite(content, mentions, !!mentions?.length);
  if ('error' in write) return failure(write.error);

  const parent = await readComment(client, parentUuid);
  if (parent.error) return failure(parent.error);
  if (!parent.row) return failure(`No comment found for ${parentUuid}`);

  const scopeRows = await readCommentRows(client, 'entity_uuid', [
    parent.row.entity_uuid,
  ]);
  if (!scopeRows) return failure('Failed to read comment thread');

  if (!rootUuidOf(parentUuid, scopeRows)) {
    return failure(
      `Comment ${parentUuid} has no thread root; its parent chain is broken or cyclic`,
    );
  }

  const { data, error } = await client.rpc('create_comment', {
    p_entity_uuid: parent.row.entity_uuid,
    p_entity_type: parent.row.entity_type,
    p_content: write.body,
    p_user_uuid: userUuid,
    p_parent_uuid: parentUuid,
    p_mentions: write.mentions ?? [],
  });

  if (error || !data) {
    return rpcFailure(
      error ?? { message: 'Failed to reply to comment' },
      'replying to comment',
    );
  }

  return readInserted(client, data as string);
};

/**
 * Edits a comment's body and, when `mentions` is given, replaces its
 * mentions (`[]` clears them). Author-only, which RLS cannot express — the
 * same UPDATE policy has to admit any editor so that anyone can resolve a
 * thread.
 */
export const updateComment = async ({
  client,
  uuid,
  content,
  userUuid,
  mentions,
}: {
  client: DataClient;
  uuid: string;
  content: string;
  userUuid: string;
  /** Replaces the comment's mentions; absent leaves them as they are. */
  mentions?: readonly CommentMentionInput[];
}): Promise<CommentWriteResult> => {
  const existing = await readComment(client, uuid);
  if (existing.error) return failure(existing.error);
  if (!existing.row) return failure(`No comment found for ${uuid}`);

  if (existing.row.user_uuid !== userUuid) {
    return failure('Permission denied: only the author can edit a comment');
  }

  let hasMentions = !!mentions?.length;
  // Kept mentions matter only to a body that is empty without them.
  if (!mentions && commentBody(content, false) === null) {
    const kept = await getCommentMentions({ client, commentUuids: [uuid] });
    if (!kept) return failure('Failed to read comment mentions');
    hasMentions = kept.has(uuid);
  }

  const write = commentWrite(content, mentions, hasMentions);
  if ('error' in write) return failure(write.error);

  const { error } = await client.rpc('update_comment', {
    p_uuid: uuid,
    p_content: write.body,
    p_mentions: write.mentions,
  });

  if (error) return rpcFailure(error, 'updating comment');

  return readWritten(client, uuid);
};

/**
 * Resolves or un-resolves a thread.
 *
 * Root-only: resolution is a property of the thread and replies inherit it.
 * Any editor may resolve, not only the author — an editorial thread is closed
 * by whoever acts on it.
 */
export const resolveComment = async ({
  client,
  uuid,
  resolved,
  userUuid,
}: {
  client: DataClient;
  uuid: string;
  resolved: boolean;
  userUuid: string;
}): Promise<CommentWriteResult> => {
  const existing = await readComment(client, uuid);
  if (existing.error) return failure(existing.error);
  if (!existing.row) return failure(`No comment found for ${uuid}`);

  if (existing.row.parent_uuid) {
    return failure(
      `Comment ${uuid} is a reply; resolve its thread root instead`,
    );
  }

  const { data, error } = await client
    .from('comments')
    .update(
      resolved
        ? { resolved_at: new Date().toISOString(), resolved_by: userUuid }
        : { resolved_at: null, resolved_by: null },
    )
    .eq('uuid', uuid)
    .select('uuid');

  if (error) {
    console.error('Error resolving comment:', error);
    return failure(error.message);
  }
  if (!data?.length) return failure(REFUSED);

  return readWritten(client, uuid);
};

/**
 * Replaces a comment's tags. Any comment, root or reply, and any editor, not
 * only the author: tagging is an editorial act, like resolving. Leaves
 * resolution alone, and resolution leaves tags alone.
 *
 * Any tag is accepted; each is normalized, and duplicates collapse.
 */
export const setCommentTags = async ({
  client,
  uuid,
  tags,
}: {
  client: DataClient;
  uuid: string;
  tags: readonly string[];
}): Promise<CommentWriteResult> => {
  const normalized = tags.map(normalizeCommentTag);
  const invalid = tags.filter((_tag, i) => !normalized[i]);
  if (invalid.length > 0) {
    return failure(
      `Invalid comment tag: ${invalid.map((tag) => JSON.stringify(tag)).join(', ')}. A tag must be 1 to ${MAX_COMMENT_TAG_LENGTH} characters.`,
    );
  }

  const existing = await readComment(client, uuid);
  if (existing.error) return failure(existing.error);
  if (!existing.row) return failure(`No comment found for ${uuid}`);

  const { data, error } = await client
    .from('comments')
    .update({ tags: [...new Set(normalized as string[])] })
    .eq('uuid', uuid)
    .select('uuid');

  if (error) {
    console.error('Error tagging comment:', error);
    return failure(error.message);
  }
  if (!data?.length) return failure(REFUSED);

  return readWritten(client, uuid);
};

/**
 * `uuid` and everything the delete cascade takes with it. Walks with a visited
 * set, so a parent cycle yields a finite list rather than spinning.
 */
const descendantUuids = (uuid: string, rows: CommentDTO[]): string[] => {
  const childrenByParent = new Map<string, string[]>();
  for (const row of rows) {
    if (!row.parent_uuid) continue;
    const siblings = childrenByParent.get(row.parent_uuid);
    if (siblings) {
      siblings.push(row.uuid);
    } else {
      childrenByParent.set(row.parent_uuid, [row.uuid]);
    }
  }

  const collected = new Set<string>([uuid]);
  const queue = [uuid];

  while (queue.length > 0) {
    const current = queue.shift() as string;
    for (const child of childrenByParent.get(current) ?? []) {
      if (collected.has(child)) continue;
      collected.add(child);
      queue.push(child);
    }
  }

  return [...collected];
};

/**
 * Deletes a comment and, through the `parent_uuid` cascade, every reply below
 * it — including replies by other authors, which is the intended thread-level
 * delete. The `comment` annotation anchoring the thread is left alone; the
 * editor removes that mark through a normal passage save.
 */
export const deleteComment = async ({
  client,
  uuid,
  userUuid,
}: {
  client: DataClient;
  uuid: string;
  userUuid: string;
}): Promise<CommentDeleteResult> => {
  const refusal = (error: string): CommentDeleteResult => ({
    success: false,
    deletedUuids: [],
    error,
  });

  const existing = await readComment(client, uuid);
  if (existing.error) return refusal(existing.error);
  if (!existing.row) return refusal(`No comment found for ${uuid}`);

  if (existing.row.user_uuid !== userUuid) {
    return refusal('Permission denied: only the author can delete a comment');
  }

  const scopeRows = await readCommentRows(client, 'entity_uuid', [
    existing.row.entity_uuid,
  ]);
  if (!scopeRows) return refusal('Failed to read comment thread');

  const deletedUuids = descendantUuids(uuid, scopeRows);

  const { data, error } = await client
    .from('comments')
    .delete()
    .eq('uuid', uuid)
    .select('uuid');

  if (error) {
    console.error('Error deleting comment:', error);
    return refusal(error.message);
  }
  if (!data?.length) return refusal(REFUSED);

  return { success: true, deletedUuids };
};
