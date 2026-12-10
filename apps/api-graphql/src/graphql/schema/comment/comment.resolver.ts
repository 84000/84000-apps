import {
  commentAnchorsInHtml,
  englishNameOf,
  getBibliographyCommentAnchors,
  getCommentsByEntityUuids,
  getCommentsMentioning,
  getCommentThreadByUuid,
  getGlossaryCommentEntries,
  getTaggedCommentWorks,
  getWorkCommentThreads,
  type AnnotationDTO,
  type Comment,
  type HtmlCommentAnchor,
} from '@eightyfourthousand/data-access';
import type { GraphQLContext } from '../../context';
import type { WorkParent } from '../work/work.types';

/** One entry's threads, as `BibliographyEntryComments` resolves them. */
interface BibliographyEntryComments {
  uuid: string;
  label: string | null;
  anchors: HtmlCommentAnchor[];
  comments: Comment[];
  unanchoredComments: Comment[];
}

/** One entry's threads, as `GlossaryEntryComments` resolves them. */
interface GlossaryEntryComments {
  uuid: string;
  label: string | null;
  anchors: HtmlCommentAnchor[];
  comments: Comment[];
}

/**
 * Parent object passed from the passages resolver. Only `uuid` is read here —
 * the anchors that place a thread come from the annotation loader, not from the
 * passage row.
 */
interface PassageParent {
  uuid: string;
}

/**
 * The uuids this passage's `comment` annotations point at, deduped, in the
 * order the annotation loader returns them — by start offset, so by position.
 *
 * Deduped because a thread can have more than one anchor in a passage: ranges
 * are stored per passage with passage-relative offsets, so a cross-passage
 * selection or a later split mints extra anchors. They must still yield one
 * thread.
 */
const anchoredThreadUuids = (annotations: AnnotationDTO[]): string[] => {
  const uuids = annotations
    .filter((annotation) => annotation.type === 'comment')
    .flatMap((annotation) => {
      const content = annotation.content as { uuid?: string }[] | undefined;
      return content?.map(({ uuid }) => uuid).filter(Boolean) ?? [];
    }) as string[];

  return [...new Set(uuids)];
};

/**
 * Field resolver for `Passage.comments`.
 *
 * Reads position from the passage's anchors, not from `comments.entity_uuid`,
 * which records only where a thread was born. Shares the annotation loader with
 * `Passage.annotations`, so selecting both costs one annotation query.
 */
export const passageCommentsResolver = async (
  parent: PassageParent,
  _args: unknown,
  ctx: GraphQLContext,
): Promise<Comment[]> => {
  // Comments are draft-only. Resolve empty before touching a loader, so a
  // published request issues no query rather than one it discards.
  if (ctx.source === 'published') {
    return [];
  }

  const annotations = await ctx.loaders.annotationsByPassageUuid.load(
    parent.uuid,
  );

  const uuids = anchoredThreadUuids(annotations);
  if (uuids.length === 0) {
    return [];
  }

  const threads = await ctx.loaders.commentThreadsByAnchorUuid.loadMany(uuids);

  // An anchor whose thread is gone drops out. The reverse — a thread whose
  // anchor is gone — is not a hole to fill here: it is unanchored by
  // definition, and reachable only by work scope.
  return threads.filter(
    (thread): thread is Comment => !!thread && !(thread instanceof Error),
  );
};

/**
 * Field resolver for `Passage.unanchoredComments`.
 *
 * Reads the passage's scope and keeps what no annotation places. The anchor
 * check is work-wide rather than over this passage's annotations: a thread
 * whose anchor moved to another passage is anchored, and reporting it here
 * would show it twice and in the wrong place.
 */
export const passageUnanchoredCommentsResolver = async (
  parent: PassageParent,
  _args: unknown,
  ctx: GraphQLContext,
): Promise<Comment[]> => {
  if (ctx.source === 'published') {
    return [];
  }

  const threads = await ctx.loaders.commentsByEntityUuid.load(parent.uuid);
  if (threads.length === 0) {
    return [];
  }

  const anchored = await ctx.loaders.anchoredCommentUuid.loadMany(
    threads.map((thread) => thread.uuid),
  );

  // An error from the loader means the anchor read failed, not that the thread
  // is unanchored -- keep it out rather than inventing a loss.
  return threads.filter((_thread, index) => anchored[index] === false);
};

/**
 * Field resolver for `Work.bibliographyComments`.
 *
 * Position comes from the marks in each entry's HTML and scope from
 * `comments.entity_uuid`. A thread in an entry's scope is unanchored only when
 * no entry in the work marks it, so one whose mark moved is not listed twice.
 */
export const workBibliographyCommentsResolver = async (
  parent: WorkParent,
  _args: unknown,
  ctx: GraphQLContext,
): Promise<BibliographyEntryComments[]> => {
  if (ctx.source === 'published') {
    return [];
  }

  const placed = await getBibliographyCommentAnchors({
    client: ctx.supabase,
    workUuid: parent.uuid,
  });
  if (!placed || placed.rows.length === 0) {
    return [];
  }

  const scope = await getCommentsByEntityUuids({
    client: ctx.supabase,
    entityUuids: placed.rows,
    entityType: 'bibliography',
    source: ctx.source,
  });

  const entries = placed.rows.filter(
    (uuid) => placed.anchorsByRow.has(uuid) || !!scope.get(uuid)?.length,
  );
  if (entries.length === 0) {
    return [];
  }

  const [threads, labels] = await Promise.all([
    ctx.loaders.commentThreadsByAnchorUuid.loadMany([...placed.markedThreads]),
    ctx.loaders.bibliographyLabelsByUuid.loadMany(entries),
  ]);

  const threadByUuid = new Map<string, Comment>();
  threads.forEach((thread) => {
    if (thread && !(thread instanceof Error)) {
      threadByUuid.set(thread.uuid, thread);
    }
  });

  return entries.flatMap((uuid, index) => {
    const anchors = placed.anchorsByRow.get(uuid) ?? [];
    const label = labels[index];
    const marked = [...new Set(anchors.map(({ comment }) => comment))];
    // A mark whose thread is gone drops out, as an annotation would.
    const comments = marked.flatMap((comment) => {
      const thread = threadByUuid.get(comment);
      return thread ? [thread] : [];
    });
    const unanchoredComments = (scope.get(uuid) ?? []).filter(
      (thread) => !placed.markedThreads.has(thread.uuid),
    );
    if (comments.length === 0 && unanchoredComments.length === 0) {
      return [];
    }

    return [
      {
        uuid,
        label: label && !(label instanceof Error) ? label.label : null,
        anchors,
        comments,
        unanchoredComments,
      },
    ];
  });
};

/**
 * Field resolver for `Work.glossaryComments`.
 *
 * Every thread in an entry's scope belongs to it, whether a mark in the
 * definition points at it or it was started on the entry as a whole. The
 * marks give the anchored ones their place in the definition.
 */
export const workGlossaryCommentsResolver = async (
  parent: WorkParent,
  _args: unknown,
  ctx: GraphQLContext,
): Promise<GlossaryEntryComments[]> => {
  if (ctx.source === 'published') {
    return [];
  }

  const entries = await getGlossaryCommentEntries({
    client: ctx.supabase,
    workUuid: parent.uuid,
  });
  if (!entries || entries.length === 0) {
    return [];
  }

  const scope = await getCommentsByEntityUuids({
    client: ctx.supabase,
    entityUuids: entries.map(({ uuid }) => uuid),
    entityType: 'glossary',
    source: ctx.source,
  });

  return entries.flatMap((entry) => {
    const comments = scope.get(entry.uuid) ?? [];
    return comments.length === 0
      ? []
      : [
          {
            uuid: entry.uuid,
            label: englishNameOf(entry)?.content ?? null,
            anchors: commentAnchorsInHtml(entry.definition ?? ''),
            comments,
          },
        ];
  });
};

/**
 * Field resolver for `Comment.author`. Separate from the thread read so the
 * identity is fetched only when selected, and batched across every comment in
 * the request when it is.
 */
export const commentAuthorResolver = (
  parent: Comment,
  _args: unknown,
  ctx: GraphQLContext,
) => ctx.loaders.userInfoById.load(parent.userUuid);

/**
 * Field resolver for `Comment.resolvedBy`. Null on an unresolved thread and on
 * every reply, which inherit their thread's resolution state rather than
 * carrying their own.
 */
export const commentResolvedByResolver = (
  parent: Comment,
  _args: unknown,
  ctx: GraphQLContext,
) =>
  parent.resolvedBy ? ctx.loaders.userInfoById.load(parent.resolvedBy) : null;

/**
 * Field resolver for `Comment.replies`. The domain type leaves `replies` absent
 * where a read found none or stopped; the schema promises a list.
 */
export const commentRepliesResolver = (parent: Comment) => parent.replies ?? [];

/**
 * Field resolver for `Comment.replyCount`. Absent only on a comment that did
 * not come from a tree build, which no resolver here returns.
 */
export const commentReplyCountResolver = (parent: Comment) =>
  parent.replyCount ?? parent.replies?.length ?? 0;

/**
 * Field resolver for `Comment.mentions`. A read that already carries them
 * (such as `commentsMentioning`) is used as is; otherwise they are batched
 * across every comment in the request.
 */
export const commentMentionsResolver = (
  parent: Comment,
  _args: unknown,
  ctx: GraphQLContext,
) =>
  parent.mentions ?? ctx.loaders.commentMentionsByCommentUuid.load(parent.uuid);

/**
 * Resolver for `Query.comment` — the rest of a branch a shallower read cut off.
 *
 * Not batched behind a loader: this answers a person expanding one thread,
 * so there is no fan-out to collapse.
 */
export const commentQueryResolver = async (
  _parent: unknown,
  args: { uuid: string; depth?: number },
  ctx: GraphQLContext,
) =>
  getCommentThreadByUuid({
    client: ctx.supabase,
    uuid: args.uuid,
    source: ctx.source,
    ...(args.depth ? { maxDepth: args.depth } : {}),
  });

/**
 * Query resolver for `taggedCommentWorks`. Gated by the comments RLS, like
 * `comment`.
 */
export const taggedCommentWorksQueryResolver = async (
  _parent: unknown,
  args: { tag: string },
  ctx: GraphQLContext,
) =>
  getTaggedCommentWorks({
    client: ctx.supabase,
    tag: args.tag,
    source: ctx.source,
  });

/**
 * Query resolver for `workCommentThreads`. Gated by the comments RLS, like
 * `comment`.
 */
export const workCommentThreadsQueryResolver = async (
  _parent: unknown,
  args: { workUuid: string },
  ctx: GraphQLContext,
) =>
  getWorkCommentThreads({
    client: ctx.supabase,
    workUuid: args.workUuid,
    source: ctx.source,
  });

/**
 * Query resolver for `commentsMentioning`. Gated by the comments RLS, like
 * `comment`.
 */
export const commentsMentioningQueryResolver = async (
  _parent: unknown,
  args: {
    workUuid?: string | null;
    toh?: string | null;
    tag?: string | null;
    resolved?: boolean | null;
  },
  ctx: GraphQLContext,
) =>
  getCommentsMentioning({
    client: ctx.supabase,
    workUuid: args.workUuid ?? undefined,
    toh: args.toh ?? undefined,
    tag: args.tag ?? undefined,
    resolved: args.resolved ?? undefined,
    source: ctx.source,
  });
