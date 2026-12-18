import { isUuid } from '@eightyfourthousand/lib-utils';
import {
  commentFromDTO,
  normalizeCommentTag,
  parseTohList,
  type Comment,
  type CommentDTO,
  type CommentEntityType,
  type CommentMention,
  type DataClient,
} from '../types';
import type { ContentSource } from '../content-source';
import { commentHtmlToPlainText } from '../html';
import {
  getPassageLocationsByUuids,
  type PassageLocation,
} from '../passage/batch';
import { inBatches } from '../passage/in-batches';
import { resolveToh } from '../publications';
import { getCommentAnchors, type CommentAnchor } from './anchors';
import { getCommentMentions, getCommentsMentioning } from './mentions';
import {
  ENTITY_TABLES,
  readCommentRows,
  readWorkCommentGroups,
  rootUuidOf,
} from './rows';

/** Minimal work metadata attached to comment lookups. */
export type CommentWorkRef = {
  uuid: string;
  toh: string | null;
  title: string | null;
};

type FolioRoute = { work_uuid: string; folio_uuid: string; toh: string };

/** Attributes for a passage mention, excluding the wording at the anchor. */
export const commentMentionData = (
  { entity, linkType, workUuid, toh }: CommentMention,
  hostWorkUuid: string,
  location?: PassageLocation | FolioRoute,
) => {
  if (!workUuid) return;
  const isSameWork = linkType !== 'work' && workUuid === hostWorkUuid;
  if (isSameWork && linkType === 'passage') {
    if (!location || !('type' in location)) return;
    const [linkToh] = parseTohList(location.toh);
    return { entity, linkType, isSameWork, subtype: location.type, linkToh };
  }
  if (linkType === 'folio') {
    if (
      !location ||
      !('work_uuid' in location) ||
      location.work_uuid !== workUuid ||
      !location.toh
    )
      return;
    return { entity, linkType, isSameWork, linkToh: location.toh };
  }
  return { entity, linkType, isSameWork, linkToh: toh };
};

type DetailedMention = CommentMention & {
  /** Available on single-thread reads when the destination can be resolved. */
  annotationData?: ReturnType<typeof commentMentionData>;
};

/** One reply inside a detailed comment thread. */
export type CommentReplyDetail = {
  uuid: string;
  body: string;
  tags: string[];
  mentions: DetailedMention[];
  createdAt: string;
};

/** A comment thread ready for MCP or editorial inspection. */
export type CommentThreadDetail = {
  uuid: string;
  entityType: CommentEntityType;
  entityUuid: string;
  /** All thread tags, including replies. */
  tags: string[];
  /** Tags on the root body alone. */
  rootTags: string[];
  /** On lists, the individual comments that satisfied the filters. */
  matchedCommentUuids?: string[];
  resolved: boolean;
  resolvedAt: string | null;
  body: string;
  mentions: DetailedMention[];
  anchors: CommentAnchor[];
  replies: CommentReplyDetail[];
  createdAt: string;
  /** The work the comment sits on, when resolved. */
  work?: CommentWorkRef;
};

const byCreatedThenUuid = (
  a: { created_at: string; uuid: string },
  b: { created_at: string; uuid: string },
) =>
  Date.parse(a.created_at) - Date.parse(b.created_at) ||
  a.uuid.localeCompare(b.uuid);

const readWorkRefs = async (
  client: DataClient,
  workUuids: readonly string[],
): Promise<Map<string, CommentWorkRef> | null> => {
  const byUuid = new Map<string, CommentWorkRef>();
  const unique = [...new Set(workUuids.filter(Boolean))];
  if (unique.length === 0) return byUuid;

  for (const batch of inBatches(unique)) {
    const { data, error } = await client
      .from('works')
      .select('uuid, toh, title')
      .in('uuid', batch);

    if (error) {
      console.error('Error reading work metadata for comments:', error);
      return null;
    }

    for (const row of (data ?? []) as CommentWorkRef[]) {
      byUuid.set(row.uuid, {
        uuid: row.uuid,
        toh: row.toh ?? null,
        title: row.title ?? null,
      });
    }
  }

  return byUuid;
};

export type CommentWorkResolution =
  | { status: 'found'; works: CommentWorkRef[] }
  | { status: 'not-found'; query: string }
  | { status: 'error'; error: string };

/**
 * Resolves a work UUID or Toh (in any usual spelling, including `toh_note`
 * aliases) to its work metadata.
 */
export const resolveCommentWorks = async ({
  client,
  workUuid,
  toh,
}: {
  client: DataClient;
  workUuid?: string;
  toh?: string;
}): Promise<CommentWorkResolution> => {
  if (workUuid) {
    const normalized = workUuid.trim().toLowerCase();
    if (!isUuid(normalized)) {
      return { status: 'not-found', query: workUuid };
    }
    const { data, error } = await client
      .from('works')
      .select('uuid, toh, title')
      .eq('uuid', normalized)
      .maybeSingle();

    if (error) {
      return { status: 'error', error: error.message };
    }
    if (!data) {
      return { status: 'not-found', query: workUuid };
    }
    const row = data as CommentWorkRef;
    return {
      status: 'found',
      works: [
        { uuid: row.uuid, toh: row.toh ?? null, title: row.title ?? null },
      ],
    };
  }

  if (toh) {
    const resolved = await resolveToh({ client, toh });
    const uuids = [...new Set(resolved.map((entry) => entry.workUuid))];
    if (uuids.length === 0) {
      return { status: 'not-found', query: toh };
    }
    const refs = await readWorkRefs(client, uuids);
    if (!refs) {
      return {
        status: 'error',
        error: `Failed to read work metadata for ${toh}`,
      };
    }
    const works = uuids
      .map((uuid) => refs.get(uuid))
      .filter((work): work is CommentWorkRef => Boolean(work));
    if (works.length === 0) {
      return { status: 'not-found', query: toh };
    }
    return { status: 'found', works };
  }

  return { status: 'not-found', query: '' };
};

/**
 * Collects every descendant of `rootUuid` inside `scopeRows` in chronological
 * order, guarding against `parent_uuid` cycles.
 */
const collectReplies = (
  rootUuid: string,
  scopeRows: readonly CommentDTO[],
): CommentDTO[] => {
  const childrenByParent = new Map<string, CommentDTO[]>();
  for (const row of scopeRows) {
    if (!row.parent_uuid) continue;
    const list = childrenByParent.get(row.parent_uuid) ?? [];
    list.push(row);
    childrenByParent.set(row.parent_uuid, list);
  }

  const visited = new Set<string>([rootUuid]);
  const queue = [rootUuid];
  const replies: CommentDTO[] = [];

  while (queue.length > 0) {
    const current = queue.shift() as string;
    for (const child of childrenByParent.get(current) ?? []) {
      if (visited.has(child.uuid)) continue;
      visited.add(child.uuid);
      replies.push(child);
      queue.push(child.uuid);
    }
  }

  return replies.sort(byCreatedThenUuid);
};

const buildThreadDetail = ({
  root,
  replies,
  mentionsByComment,
  anchorsByComment,
  matches,
  work,
}: {
  root: CommentDTO;
  replies: CommentDTO[];
  mentionsByComment: Map<string, CommentMention[]>;
  anchorsByComment: Map<string, CommentAnchor[]>;
  matches?: (row: CommentDTO) => boolean;
  work?: CommentWorkRef;
}): CommentThreadDetail => {
  const tagSet = new Set<string>(root.tags ?? []);
  const replyDetails: CommentReplyDetail[] = replies.map((reply) => {
    const replyTags = [...new Set(reply.tags ?? [])].sort();
    for (const tag of replyTags) tagSet.add(tag);
    const replyMentions = mentionsByComment.get(reply.uuid) ?? [];
    return {
      uuid: reply.uuid,
      body: commentHtmlToPlainText(reply.content),
      tags: replyTags,
      mentions: replyMentions,
      createdAt: reply.created_at,
    };
  });

  const detail: CommentThreadDetail = {
    uuid: root.uuid,
    entityType: root.entity_type,
    entityUuid: root.entity_uuid,
    tags: [...tagSet].sort(),
    rootTags: [...new Set(root.tags ?? [])].sort(),
    resolved: Boolean(root.resolved_at),
    resolvedAt: root.resolved_at ?? null,
    body: commentHtmlToPlainText(root.content),
    mentions: mentionsByComment.get(root.uuid) ?? [],
    anchors:
      root.entity_type === 'passage'
        ? (anchorsByComment.get(root.uuid) ?? [])
        : [],
    replies: replyDetails,
    createdAt: root.created_at,
  };

  if (matches) {
    detail.matchedCommentUuids = [root, ...replies]
      .filter(matches)
      .map((comment) => comment.uuid);
  }
  if (work) {
    detail.work = work;
  }

  return detail;
};

/**
 * Lists one work's comment threads with plain-text bodies, tags, resolved
 * state, structured mentions, passage anchors, and replies. Empty for a
 * `published` source. Null when a read fails.
 */
export const getWorkCommentDetails = async ({
  client,
  workUuid,
  tag,
  resolved,
  source = 'draft',
}: {
  client: DataClient;
  workUuid: string;
  tag?: string;
  resolved?: boolean;
  source?: ContentSource;
}): Promise<CommentThreadDetail[] | null> => {
  if (source === 'published') return [];

  const normalizedTag = tag === undefined ? null : normalizeCommentTag(tag);
  if (tag !== undefined && !normalizedTag) return [];

  const groups = await readWorkCommentGroups(client, workUuid);
  if (!groups) return null;
  const matching = groups.filter(
    ({ root, tags }) =>
      (resolved === undefined || Boolean(root.resolved_at) === resolved) &&
      (!normalizedTag || tags.has(normalizedTag)),
  );
  if (!matching.length) return [];

  const matchingCommentUuids = matching.flatMap(({ members }) =>
    members.map((member) => member.uuid),
  );

  const [fullRows, mentionsByComment, anchorsByComment] = await Promise.all([
    readCommentRows(client, 'uuid', matchingCommentUuids),
    getCommentMentions({ client, commentUuids: matchingCommentUuids }),
    getCommentAnchors({
      client,
      commentUuids: matching
        .filter(({ root }) => root.entity_type === 'passage')
        .map(({ root }) => root.uuid),
      source,
    }),
  ]);

  if (!fullRows || !mentionsByComment || !anchorsByComment) return null;

  const fullByUuid = new Map(fullRows.map((row) => [row.uuid, row]));
  const details: CommentThreadDetail[] = [];

  for (const { root: rootSummary, members } of matching) {
    const root = fullByUuid.get(rootSummary.uuid);
    if (!root) continue;
    const threadRows = members
      .map((member) => fullByUuid.get(member.uuid))
      .filter((member): member is CommentDTO => Boolean(member));
    const replies = collectReplies(root.uuid, threadRows);
    details.push(
      buildThreadDetail({
        root,
        replies,
        mentionsByComment,
        anchorsByComment,
        matches: (row) => !normalizedTag || !!row.tags?.includes(normalizedTag),
      }),
    );
  }

  return details;
};

/**
 * Lists every comment thread across the library whose mention points at any of
 * `workUuids`, deduplicated by thread root and enriched with its source work's
 * metadata, passage anchors, replies, and mentions. Empty for `published`. Null
 * when a read fails.
 */
export const getMentioningCommentDetails = async ({
  client,
  workUuids,
  tag,
  resolved,
  source = 'draft',
}: {
  client: DataClient;
  workUuids: readonly string[];
  tag?: string;
  resolved?: boolean;
  source?: ContentSource;
}): Promise<CommentThreadDetail[] | null> => {
  if (source === 'published' || workUuids.length === 0) return [];

  const hitHostWorkByComment = new Map<string, string | undefined>();
  const hitEntityScopes = new Set<string>();

  for (const targetWorkUuid of workUuids) {
    const hits = await getCommentsMentioning({
      client,
      workUuid: targetWorkUuid,
      tag,
      resolved,
      source,
    });
    if (!hits) return null;
    for (const hit of hits) {
      const uuid = hit.comment.uuid;
      hitHostWorkByComment.set(
        uuid,
        hitHostWorkByComment.get(uuid) ?? hit.workUuid,
      );
      hitEntityScopes.add(hit.comment.entityUuid);
    }
  }

  if (!hitHostWorkByComment.size) return [];

  const scopeRows = await readCommentRows(client, 'entity_uuid', [
    ...hitEntityScopes,
  ]);
  if (!scopeRows) return null;

  const byUuid = new Map(scopeRows.map((row) => [row.uuid, row]));
  const byEntity = new Map<string, CommentDTO[]>();
  for (const row of scopeRows) {
    const list = byEntity.get(row.entity_uuid) ?? [];
    list.push(row);
    byEntity.set(row.entity_uuid, list);
  }

  // Deduplicate to one entry per thread root, preserving host work metadata.
  // Comments inside or descending from a `parent_uuid` cycle have no root
  // (`rootUuidOf` returns undefined) and are skipped, matching
  // `getWorkCommentDetails` and `threadsFromComments`.
  const rootsByUuid = new Map<
    string,
    { root: CommentDTO; hostWorkUuid?: string }
  >();
  for (const [hitUuid, hostWorkUuid] of hitHostWorkByComment) {
    const rootUuid = rootUuidOf(hitUuid, byUuid);
    if (!rootUuid) continue;
    const root = byUuid.get(rootUuid);
    if (!root) continue;
    const existing = rootsByUuid.get(root.uuid);
    if (existing) {
      if (!existing.hostWorkUuid && hostWorkUuid) {
        existing.hostWorkUuid = hostWorkUuid;
      }
      continue;
    }
    rootsByUuid.set(root.uuid, { root, hostWorkUuid });
  }

  const orderedEntries = [...rootsByUuid.values()].sort((a, b) =>
    byCreatedThenUuid(a.root, b.root),
  );
  const repliesByRoot = new Map<string, CommentDTO[]>();
  const allCommentUuids: string[] = [];

  for (const { root } of orderedEntries) {
    const replies = collectReplies(
      root.uuid,
      byEntity.get(root.entity_uuid) ?? [root],
    );
    repliesByRoot.set(root.uuid, replies);
    allCommentUuids.push(root.uuid, ...replies.map((reply) => reply.uuid));
  }

  const hostWorkUuids = orderedEntries
    .map((entry) => entry.hostWorkUuid)
    .filter((uuid): uuid is string => Boolean(uuid));

  const [mentionsByComment, anchorsByComment, workRefs] = await Promise.all([
    getCommentMentions({ client, commentUuids: allCommentUuids }),
    getCommentAnchors({
      client,
      commentUuids: orderedEntries
        .filter(({ root }) => root.entity_type === 'passage')
        .map(({ root }) => root.uuid),
      source,
    }),
    readWorkRefs(client, hostWorkUuids),
  ]);

  if (!mentionsByComment || !anchorsByComment || !workRefs) return null;

  return orderedEntries.map(({ root, hostWorkUuid }) =>
    buildThreadDetail({
      root,
      replies: repliesByRoot.get(root.uuid) ?? [],
      mentionsByComment,
      anchorsByComment,
      matches: (row) => hitHostWorkByComment.has(row.uuid),
      work: hostWorkUuid ? workRefs.get(hostWorkUuid) : undefined,
    }),
  );
};

type HostWorkLookupResult =
  | { status: 'found'; workUuid: string | null }
  | { status: 'error'; error: string };

const resolveHostWorkUuid = async (
  client: DataClient,
  root: CommentDTO,
  anchors: readonly CommentAnchor[],
): Promise<HostWorkLookupResult> => {
  if (root.entity_type === 'work') {
    return { status: 'found', workUuid: root.entity_uuid };
  }
  const entityUuid = anchors[0]?.passageUuid ?? root.entity_uuid;
  const { data, error } = await client
    .from(ENTITY_TABLES[root.entity_type])
    .select('work_uuid')
    .eq('uuid', entityUuid)
    .maybeSingle();
  if (error) {
    console.error('Error reading host work for comment:', error);
    return { status: 'error', error: error.message };
  }
  return {
    status: 'found',
    workUuid: (data as { work_uuid: string } | null)?.work_uuid ?? null,
  };
};

// Only single-thread reads need to prepare the conversion.
const addAnnotationData = async (
  client: DataClient,
  thread: CommentThreadDetail,
  hostWorkUuid: string,
) => {
  const mentions = [thread, ...thread.replies].flatMap((row) => row.mentions);
  const targets = mentions
    .filter((m) => m.linkType === 'passage' && m.workUuid === hostWorkUuid)
    .map((m) => m.entity);
  const locations = new Map<string, PassageLocation>();
  for (const passageUuids of inBatches([...new Set(targets)])) {
    const batch = await getPassageLocationsByUuids({
      client,
      passageUuids,
      source: 'draft',
    });
    for (const [id, location] of batch) locations.set(id, location);
  }
  // The entity route looks up a folio by UUID alone. A shared folio
  // cannot be converted safely, and works.toh may name another placement.
  const folios = new Map<string, FolioRoute | undefined>();
  const ids = mentions
    .filter((m) => m.linkType === 'folio')
    .map((m) => m.entity);
  for (const batch of inBatches([...new Set(ids)])) {
    const { data, error, count } = await client
      .from('tibetan_works_folios')
      .select('work_uuid, folio_uuid, toh', { count: 'exact' })
      .in('folio_uuid', batch);
    if (error || !data || count !== data.length) continue;
    for (const row of data as FolioRoute[]) {
      const id = row.folio_uuid;
      folios.set(id, folios.has(id) ? undefined : row);
    }
  }
  for (const mention of mentions) {
    mention.annotationData = commentMentionData(
      mention,
      hostWorkUuid,
      mention.linkType === 'folio'
        ? folios.get(mention.entity)
        : locations.get(mention.entity),
    );
  }
};

export type CommentThreadLookupResult =
  | { status: 'found'; thread: CommentThreadDetail }
  | { status: 'not-found' }
  | { status: 'error'; error: string };

/**
 * Fetches one comment thread by root or reply UUID, including plain-text body,
 * tags, resolved state, structured mentions, passage anchors, replies, and host
 * work metadata. Returns `not-found` for `published`.
 */
export const getCommentThreadDetail = async ({
  client,
  uuid,
  source = 'draft',
}: {
  client: DataClient;
  uuid: string;
  source?: ContentSource;
}): Promise<CommentThreadLookupResult> => {
  if (source === 'published') return { status: 'not-found' };

  const normalized = uuid.trim().toLowerCase();
  if (!isUuid(normalized)) return { status: 'not-found' };

  const rows = await readCommentRows(client, 'uuid', [normalized]);
  if (!rows) {
    return { status: 'error', error: `Failed to read comment ${uuid}` };
  }
  const [target] = rows;
  if (!target) return { status: 'not-found' };

  const scopeRows = await readCommentRows(client, 'entity_uuid', [
    target.entity_uuid,
  ]);
  if (!scopeRows) {
    return { status: 'error', error: `Failed to read comment thread ${uuid}` };
  }

  const byUuid = new Map(scopeRows.map((row) => [row.uuid, row]));
  const rootUuid = rootUuidOf(target.uuid, byUuid) ?? target.uuid;
  const root = byUuid.get(rootUuid) ?? target;
  const replies = collectReplies(root.uuid, scopeRows);
  const allCommentUuids = [root.uuid, ...replies.map((reply) => reply.uuid)];

  const [mentionsByComment, anchorsByComment] = await Promise.all([
    getCommentMentions({ client, commentUuids: allCommentUuids }),
    root.entity_type === 'passage'
      ? getCommentAnchors({ client, commentUuids: [root.uuid], source })
      : Promise.resolve(new Map<string, CommentAnchor[]>()),
  ]);

  if (!mentionsByComment || !anchorsByComment) {
    return {
      status: 'error',
      error: `Failed to read comment mentions or anchors for ${uuid}`,
    };
  }

  const anchors = anchorsByComment.get(root.uuid) ?? [];
  const hostWork = await resolveHostWorkUuid(client, root, anchors);
  if (hostWork.status === 'error') {
    return {
      status: 'error',
      error: `Failed to read host work for comment ${uuid}: ${hostWork.error}`,
    };
  }
  const workRefs = hostWork.workUuid
    ? await readWorkRefs(client, [hostWork.workUuid])
    : new Map<string, CommentWorkRef>();
  if (!workRefs) {
    return {
      status: 'error',
      error: `Failed to read host work metadata for comment ${uuid}`,
    };
  }
  const work = hostWork.workUuid ? workRefs.get(hostWork.workUuid) : undefined;

  const thread = buildThreadDetail({
    root,
    replies,
    mentionsByComment,
    anchorsByComment,
    work,
  });
  if (work) await addAnnotationData(client, thread, work.uuid);
  return { status: 'found', thread };
};

export type CommentRowLookupResult =
  | { status: 'found'; comment: Comment }
  | { status: 'not-found' }
  | { status: 'error'; error: string };

/** Reads one comment row by UUID without fetching anchors or mentions. */
export const getCommentByUuid = async ({
  client,
  uuid,
}: {
  client: DataClient;
  uuid: string;
}): Promise<CommentRowLookupResult> => {
  const normalized = uuid.trim().toLowerCase();
  if (!isUuid(normalized)) return { status: 'not-found' };

  const rows = await readCommentRows(client, 'uuid', [normalized]);
  if (!rows) {
    return { status: 'error', error: `Failed to read comment ${uuid}` };
  }
  const [row] = rows;
  if (!row) return { status: 'not-found' };
  return { status: 'found', comment: commentFromDTO(row) };
};
