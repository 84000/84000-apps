import type { AnnotationDTO, DataClient } from '../types';
import {
  DEFAULT_CONTENT_SOURCE,
  rpcFor,
  type ContentSource,
} from '../content-source';

/** The annotation type whose content names a comment thread. */
const COMMENT_ANNOTATION_TYPE = 'comment';

/** One passage span anchoring a comment thread. */
export type CommentAnchor = {
  /** The `comment` annotation's uuid on `passageUuid`. */
  annotationUuid: string;
  passageUuid: string;
  passageLabel: string | null;
  start: number;
  end: number;
  /** The passage text covered by `start`–`end`. */
  text: string;
};

type AnchorPassageRow = {
  uuid: string;
  label: string | null;
  content: string | null;
  sort: number | null;
};

const commentUuidOfAnnotation = (
  content: AnnotationDTO['content'],
): string | null => {
  if (!Array.isArray(content)) return null;
  for (const item of content) {
    if (item && typeof item.uuid === 'string' && item.uuid) {
      return item.uuid;
    }
  }
  return null;
};

/**
 * Batched because PostgREST rejects a URL over ~16KB, and an RPC argument list
 * counts toward it (`postgrest-silent-limits`). Matches the uuid batch size the
 * comment reads use.
 */
const UUID_BATCH_SIZE = 200;

/** PostgREST returns at most this many rows per request. */
const PAGE_SIZE = 1000;

/**
 * The passages anchoring each of `commentUuids`, keyed by comment uuid. A
 * comment nothing anchors is absent. Null when the read fails.
 */
export const getCommentAnchorPassageUuids = async ({
  client,
  commentUuids,
  source = DEFAULT_CONTENT_SOURCE,
}: {
  client: DataClient;
  commentUuids: readonly string[];
  source?: ContentSource;
}): Promise<Map<string, string[]> | null> => {
  const passagesByComment = new Map<string, string[]>();

  if (source === 'published' || commentUuids.length === 0) {
    return passagesByComment;
  }

  for (let i = 0; i < commentUuids.length; i += UUID_BATCH_SIZE) {
    const batch = commentUuids.slice(i, i + UUID_BATCH_SIZE) as string[];

    // A thread may be marked on many passages, so one batch can return more
    // rows than a page holds.
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const { data, error } = await client
        .rpc(rpcFor('passageReferences', source), {
          annotation_type: COMMENT_ANNOTATION_TYPE,
          target_uuids: batch,
        })
        .order('target_uuid', { ascending: true })
        .order('passage_uuid', { ascending: true })
        .range(offset, offset + PAGE_SIZE - 1);

      if (error) {
        console.error('Error reading comment anchors:', error);
        return null;
      }

      const rows = (data ?? []) as {
        passage_uuid: string | null;
        target_uuid: string | null;
      }[];
      for (const { passage_uuid, target_uuid } of rows) {
        if (!target_uuid) continue;
        const passages = passagesByComment.get(target_uuid) ?? [];
        if (passage_uuid && !passages.includes(passage_uuid)) {
          passages.push(passage_uuid);
        }
        passagesByComment.set(target_uuid, passages);
      }
      if (rows.length < PAGE_SIZE) break;
    }
  }

  return passagesByComment;
};

/**
 * Which of `commentUuids` still have a `comment` annotation pointing at them.
 *
 * The complement is what makes a thread unanchored: a thread nothing points at
 * has no position, and so cannot be found by the reads that resolve position.
 * Deliberately not scoped to a work — a thread uuid is unique, and an anchor
 * may sit on a passage the caller did not ask about, which is exactly the case
 * that must not be mistaken for no anchor at all.
 *
 * Empty for a `published` content source: comment annotations are excluded from
 * published data, so every thread would look unanchored there.
 */
export const getAnchoredCommentUuids = async ({
  client,
  commentUuids,
  source = DEFAULT_CONTENT_SOURCE,
}: {
  client: DataClient;
  commentUuids: readonly string[];
  source?: ContentSource;
}): Promise<Set<string>> => {
  if (source === 'published' || commentUuids.length === 0) {
    return new Set();
  }

  const passages = await getCommentAnchorPassageUuids({
    client,
    commentUuids,
    source,
  });

  // An empty set would report every thread as unanchored, which reads as the
  // anchors having been deleted. Failing closed keeps a read error from looking
  // like data loss.
  return passages ? new Set(passages.keys()) : new Set(commentUuids);
};

/**
 * Every passage anchor (annotation uuid, passage uuid/label, offsets, and
 * anchored text) for each of `commentUuids`, keyed by comment uuid. Comments
 * with no passage anchor are absent. Null when a read fails.
 */
export const getCommentAnchors = async ({
  client,
  commentUuids,
  source = DEFAULT_CONTENT_SOURCE,
}: {
  client: DataClient;
  commentUuids: readonly string[];
  source?: ContentSource;
}): Promise<Map<string, CommentAnchor[]> | null> => {
  const anchorsByComment = new Map<string, CommentAnchor[]>();

  if (source === 'published' || commentUuids.length === 0) {
    return anchorsByComment;
  }

  const passagesByComment = await getCommentAnchorPassageUuids({
    client,
    commentUuids,
    source,
  });
  if (!passagesByComment) return null;

  const wanted = new Set(commentUuids);
  const uniquePassages = [
    ...new Set([...passagesByComment.values()].flat()),
  ];
  if (uniquePassages.length === 0) return anchorsByComment;

  const passageByUuid = new Map<string, AnchorPassageRow>();
  for (let i = 0; i < uniquePassages.length; i += UUID_BATCH_SIZE) {
    const batch = uniquePassages.slice(i, i + UUID_BATCH_SIZE);
    const { data, error } = await client
      .from('passages')
      .select('uuid, label, content, sort')
      .in('uuid', batch);

    if (error) {
      console.error('Error reading comment anchor passages:', error);
      return null;
    }

    for (const row of (data ?? []) as AnchorPassageRow[]) {
      passageByUuid.set(row.uuid, row);
    }
  }

  const commentAnnotations: AnnotationDTO[] = [];
  for (let i = 0; i < uniquePassages.length; i += UUID_BATCH_SIZE) {
    const batch = uniquePassages.slice(i, i + UUID_BATCH_SIZE);
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const { data, error } = await client
        .from('passage_annotations')
        .select('uuid, passage_uuid, type, start, end, content')
        .eq('type', COMMENT_ANNOTATION_TYPE)
        .in('passage_uuid', batch)
        .order('passage_uuid', { ascending: true })
        .order('uuid', { ascending: true })
        .range(offset, offset + PAGE_SIZE - 1);

      if (error) {
        console.error('Error reading comment anchor annotations:', error);
        return null;
      }

      const page = (data ?? []) as AnnotationDTO[];
      commentAnnotations.push(...page);
      if (page.length < PAGE_SIZE) break;
    }
  }

  const grouped = new Map<
    string,
    { sort: number; anchor: CommentAnchor }[]
  >();

  for (const row of commentAnnotations) {
    const commentUuid = commentUuidOfAnnotation(row.content);
    if (!commentUuid || !wanted.has(commentUuid) || !row.passage_uuid) continue;
    const passageUuid = row.passage_uuid;
    const passage = passageByUuid.get(passageUuid);
    const content = passage?.content ?? '';
    const start = Math.max(0, Math.min(content.length, row.start));
    const end = Math.max(start, Math.min(content.length, row.end));
    const list = grouped.get(commentUuid) ?? [];
    list.push({
      sort: passage?.sort ?? Number.MAX_SAFE_INTEGER,
      anchor: {
        annotationUuid: row.uuid,
        passageUuid,
        passageLabel: passage?.label ?? null,
        start: row.start,
        end: row.end,
        text: content.slice(start, end),
      },
    });
    grouped.set(commentUuid, list);
  }

  for (const [commentUuid, items] of grouped) {
    items.sort(
      (a, b) =>
        a.sort - b.sort ||
        a.anchor.passageUuid.localeCompare(b.anchor.passageUuid) ||
        a.anchor.start - b.anchor.start ||
        a.anchor.end - b.anchor.end ||
        a.anchor.annotationUuid.localeCompare(b.anchor.annotationUuid),
    );
    anchorsByComment.set(
      commentUuid,
      items.map((item) => item.anchor),
    );
  }

  return anchorsByComment;
};
