import { v4 as uuidv4 } from 'uuid';
import { hasPermission } from '../../auth';
import type { AnnotationDTO, DataClient } from '../../types';
import type { CommentAnchor } from '../../comment/anchors';
import { readCommentRows } from '../../comment/rows';

const COMMENT_ANNOTATION_TYPE = 'comment';

const REFUSED =
  'Write was refused. You may not have permission to change this comment anchor.';

/** Outcome of creating a single comment anchor on a passage. */
export type CommentAnchorWriteResult = {
  success: boolean;
  anchor?: CommentAnchor;
  error?: string;
};

/** Outcome of removing a single comment anchor from a passage. */
export type CommentAnchorDeleteResult = {
  success: boolean;
  uuid?: string;
  error?: string;
};

const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff;
const isLowSurrogate = (code: number) => code >= 0xdc00 && code <= 0xdfff;

const splitsSurrogatePair = (text: string, index: number): boolean =>
  index > 0 &&
  index < text.length &&
  isHighSurrogate(text.charCodeAt(index - 1)) &&
  isLowSurrogate(text.charCodeAt(index));

/**
 * Extracts every referenced comment UUID from a comment annotation's content.
 * Returns null if content is missing, empty, or contains any entry without a
 * non-empty string `uuid`, so callers fail closed for non-editors.
 */
const commentUuidsOfContent = (
  content: AnnotationDTO['content'],
): string[] | null => {
  if (!Array.isArray(content) || content.length === 0) return null;
  const uuids: string[] = [];
  for (const item of content) {
    if (!item || typeof item !== 'object') return null;
    const uuid = (item as { uuid?: unknown }).uuid;
    if (typeof uuid !== 'string' || !uuid) return null;
    uuids.push(uuid);
  }
  return [...new Set(uuids)];
};

/**
 * Anchors an existing thread root onto a UTF-16 character range of one passage
 * by writing a single `type = 'comment'` row in `passage_annotations`.
 *
 * Designed for `editor.read` callers that cannot run the full passage save.
 */
export const createCommentAnchor = async ({
  client,
  commentUuid,
  passageUuid,
  start,
  end,
  toh,
}: {
  client: DataClient;
  commentUuid: string;
  passageUuid: string;
  start: number;
  end: number;
  toh?: string | null;
}): Promise<CommentAnchorWriteResult> => {
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end <= start
  ) {
    return {
      success: false,
      error: `Invalid comment anchor range [${start}, ${end})`,
    };
  }

  const commentRows = await readCommentRows(client, 'uuid', [commentUuid]);
  if (!commentRows) {
    return { success: false, error: 'Failed to read comment' };
  }
  const [comment] = commentRows;
  if (!comment) {
    return { success: false, error: `No comment found for ${commentUuid}` };
  }
  if (comment.parent_uuid) {
    return {
      success: false,
      error: `Comment ${commentUuid} is a reply; anchor its thread root instead`,
    };
  }
  if (comment.entity_type !== 'passage') {
    return {
      success: false,
      error: `Only passage comment threads can be anchored to a passage`,
    };
  }

  const { data: passage, error: passageError } = await client
    .from('passages')
    .select('uuid, work_uuid, label, content')
    .eq('uuid', passageUuid)
    .maybeSingle();

  if (passageError) {
    console.error('Error reading passage for comment anchor:', passageError);
    return { success: false, error: passageError.message };
  }
  if (!passage) {
    return { success: false, error: `No passage found for ${passageUuid}` };
  }

  const passageRow = passage as {
    uuid: string;
    work_uuid: string;
    label: string | null;
    content: string | null;
  };
  if (comment.entity_uuid !== passageUuid) {
    const { data: hostPassage, error: hostError } = await client
      .from('passages')
      .select('work_uuid')
      .eq('uuid', comment.entity_uuid)
      .maybeSingle();
    if (hostError) {
      console.error('Error verifying comment host passage:', hostError);
      return { success: false, error: hostError.message };
    }
    if (
      !hostPassage ||
      (hostPassage as { work_uuid: string }).work_uuid !== passageRow.work_uuid
    ) {
      return {
        success: false,
        error: 'Comment thread does not belong to this passage’s work',
      };
    }
  }

  const content = passageRow.content ?? '';
  if (end > content.length) {
    return {
      success: false,
      error: `Comment anchor range [${start}, ${end}) exceeds passage length ${content.length}`,
    };
  }
  if (splitsSurrogatePair(content, start) || splitsSurrogatePair(content, end)) {
    return {
      success: false,
      error: `Comment anchor range [${start}, ${end}) splits a UTF-16 surrogate pair`,
    };
  }

  const annotationUuid = uuidv4();
  const { data, error } = await client
    .from('passage_annotations')
    .insert({
      uuid: annotationUuid,
      passage_uuid: passageUuid,
      type: COMMENT_ANNOTATION_TYPE,
      start,
      end,
      content: [{ uuid: commentUuid }],
      toh: toh ?? null,
    })
    .select('uuid, passage_uuid, start, end')
    .single();

  if (error || !data) {
    console.error('Error creating comment anchor:', error);
    return {
      success: false,
      error: error?.message ?? 'Failed to create comment anchor',
    };
  }

  return {
    success: true,
    anchor: {
      annotationUuid: (data as { uuid: string }).uuid,
      passageUuid: (data as { passage_uuid: string }).passage_uuid,
      passageLabel: (passage as { label: string | null }).label ?? null,
      start: (data as { start: number }).start,
      end: (data as { end: number }).end,
      text: content.slice(start, end),
    },
  };
};

/**
 * Removes a single `type = 'comment'` row from `passage_annotations`.
 *
 * Refuses non-comment annotations and requires either authorship of the
 * anchored thread or `editor.edit` permission.
 */
export const deleteCommentAnchor = async ({
  client,
  uuid,
  userUuid,
}: {
  client: DataClient;
  uuid: string;
  userUuid: string;
}): Promise<CommentAnchorDeleteResult> => {
  const { data: existing, error: readError } = await client
    .from('passage_annotations')
    .select('uuid, type, content')
    .eq('uuid', uuid)
    .maybeSingle();

  if (readError) {
    console.error('Error reading comment anchor:', readError);
    return { success: false, error: readError.message };
  }
  if (!existing) {
    return { success: false, error: `No comment anchor found for ${uuid}` };
  }

  const row = existing as unknown as Pick<
    AnnotationDTO,
    'uuid' | 'type' | 'content'
  >;
  if (row.type !== COMMENT_ANNOTATION_TYPE) {
    return {
      success: false,
      error:
        'Permission denied: only comment anchors can be removed through this path',
    };
  }

  const commentUuids = commentUuidsOfContent(row.content);
  let authoredAll = false;
  if (commentUuids) {
    const commentRows = await readCommentRows(client, 'uuid', commentUuids);
    if (!commentRows) {
      return { success: false, error: 'Failed to read anchored comment' };
    }
    const byUuid = new Map(commentRows.map((c) => [c.uuid, c]));
    authoredAll = commentUuids.every(
      (id) => byUuid.get(id)?.user_uuid === userUuid,
    );
  }
  if (!authoredAll) {
    const canEdit = await hasPermission({
      client,
      permission: 'editor.edit',
    });
    if (!canEdit) {
      return {
        success: false,
        error:
          'Permission denied: only the comment author or an editor can remove this anchor',
      };
    }
  }

  const { data, error } = await client
    .from('passage_annotations')
    .delete()
    .eq('uuid', uuid)
    .eq('type', COMMENT_ANNOTATION_TYPE)
    .select('uuid');

  if (error) {
    console.error('Error deleting comment anchor:', error);
    return { success: false, error: error.message };
  }
  if (!data?.length) {
    return { success: false, error: REFUSED };
  }

  return { success: true, uuid };
};
