import { readCommentRows, rootUuidOf } from '../comment/rows';
import type { DataClient } from '../types';
import { inBatches } from './in-batches';

/** The annotation types whose content names a passage they point at. */
export const PASSAGE_LINK_TYPES = [
  'end-note-link',
  'mention',
  'internal-link',
] as const;

export type PassageLinkKind = (typeof PASSAGE_LINK_TYPES)[number];

/** An annotation on another passage that points at one being read. */
export type PassageLinkReference = {
  kind: PassageLinkKind;
  annotationUuid: string;
  /** The passage it points at. */
  target: string;
  /** The passage holding it. */
  passageUuid: string;
  passageLabel: string;
  /** The holding passage's work, and its Toh numbers (`toh1,toh2`). */
  workUuid: string;
  workToh: string | null;
  /** Whether it is held in another work than its target's. */
  otherWork: boolean;
};

/** A comment whose body mentions a passage being read. */
export type PassageCommentMentionReference = {
  commentUuid: string;
  target: string;
};

/** A Tibetan alignment row of a passage being read. */
export type PassageAlignmentReference = {
  uuid: string;
  target: string;
  toh: string | null;
  startFolio: string | null;
  endFolio: string | null;
};

/** A `folio_annotations` row naming a passage being read. */
export type PassageFolioAnnotationReference = {
  uuid: string;
  target: string;
};

/** A comment thread anchored on a passage being read. */
export type PassageCommentThreadReference = {
  /** The thread's root comment. */
  threadUuid: string;
  target: string;
};

/**
 * What points at a set of passages and lives outside them: what deleting
 * them removes or leaves pointing at nothing, and what giving them new
 * uuids would have to carry over.
 */
export type PassageReferences = {
  /**
   * Endnote links, mentions and internal links on passages outside the set,
   * in any work. Links between passages of the set are left out.
   */
  links: PassageLinkReference[];
  /** Comments whose body mentions a passage of the set. */
  commentMentions: PassageCommentMentionReference[];
  /** Alignment rows, which the database keeps but detaches from a deleted passage. */
  alignments: PassageAlignmentReference[];
  /** Rows whose foreign key, with no `ON DELETE` action, blocks a delete. */
  folioAnnotations: PassageFolioAnnotationReference[];
  /** Threads with a mark on a passage of the set. */
  comments: PassageCommentThreadReference[];
};

/** Whether nothing points at the passages. */
export const hasNoPassageReferences = (refs: PassageReferences): boolean =>
  refs.links.length === 0 &&
  refs.commentMentions.length === 0 &&
  refs.alignments.length === 0 &&
  refs.folioAnnotations.length === 0 &&
  refs.comments.length === 0;

type Read<T> = { data: T } | { error: string };

/** PostgREST returns at most this many rows per request. */
const PAGE_SIZE = 1000;

/** Per-target lookups in flight at once. */
const PARALLEL = 8;

const failed = (what: string, error: { message: string }) => {
  console.error(`Error reading ${what}:`, error);
  return { error: `Failed to read ${what}: ${error.message}` };
};

/** Run `read` for every value, a few at a time, stopping at the first error. */
const eachInTurn = async <T>(
  values: readonly string[],
  read: (value: string) => Promise<Read<T[]>>,
): Promise<Read<T[]>> => {
  const rows: T[] = [];
  for (let i = 0; i < values.length; i += PARALLEL) {
    const results = await Promise.all(values.slice(i, i + PARALLEL).map(read));
    for (const result of results) {
      if ('error' in result) return result;
      rows.push(...result.data);
    }
  }
  return { data: rows };
};

/** The link annotations naming `target` in their content, every page. */
const linksTo = async (
  client: DataClient,
  target: string,
): Promise<
  Read<{ uuid: string; type: PassageLinkKind; passage_uuid: string }[]>
> => {
  const rows: { uuid: string; type: PassageLinkKind; passage_uuid: string }[] =
    [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await client
      .from('passage_annotations')
      .select('uuid, type, passage_uuid')
      .in('type', [...PASSAGE_LINK_TYPES])
      // A string, as jsonb takes it: an array would be sent as a Postgres one.
      .filter('content', 'cs', JSON.stringify([{ uuid: target }]))
      .order('uuid', { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) return failed('links to passages', error);
    rows.push(...((data ?? []) as typeof rows));
    if ((data?.length ?? 0) < PAGE_SIZE) return { data: rows };
  }
};

type PassageHome = { label: string; workUuid: string; workToh: string | null };

/** Label and work of each passage, by uuid. */
const readPassageHomes = async (
  client: DataClient,
  uuids: readonly string[],
): Promise<Read<Map<string, PassageHome>>> => {
  const homes = new Map<string, PassageHome>();
  for (const batch of inBatches(uuids)) {
    const { data, error } = await client
      .from('passages')
      .select('uuid, label, work_uuid, works(toh)')
      .in('uuid', batch);
    if (error) return failed('passages', error);
    for (const row of data ?? []) {
      const work = row.works as { toh?: string | null } | null | undefined;
      homes.set(row.uuid as string, {
        label: (row.label as string | null) ?? '',
        workUuid: row.work_uuid as string,
        workToh: work?.toh ?? null,
      });
    }
  }
  return { data: homes };
};

const readLinks = async (
  client: DataClient,
  targets: readonly string[],
): Promise<Read<PassageLinkReference[]>> => {
  const inSet = new Set(targets);
  const found = await eachInTurn(targets, async (target) => {
    const rows = await linksTo(client, target);
    if ('error' in rows) return rows;
    return { data: rows.data.map((row) => ({ ...row, target })) };
  });
  if ('error' in found) return found;
  const outside = found.data.filter((row) => !inSet.has(row.passage_uuid));

  const homes = await readPassageHomes(client, [
    ...new Set([...targets, ...outside.map((row) => row.passage_uuid)]),
  ]);
  if ('error' in homes) return homes;
  const links: PassageLinkReference[] = [];
  for (const row of outside) {
    // Kept when its passage can't be read: the save still deletes it.
    const holder = homes.data.get(row.passage_uuid) ?? {
      label: '',
      workUuid: '',
      workToh: null,
    };
    links.push({
      kind: row.type,
      annotationUuid: row.uuid,
      target: row.target,
      passageUuid: row.passage_uuid,
      passageLabel: holder.label,
      workUuid: holder.workUuid,
      workToh: holder.workToh,
      otherWork:
        !!holder.workUuid &&
        homes.data.get(row.target)?.workUuid !== holder.workUuid,
    });
  }
  return { data: links };
};

const readCommentMentions = (
  client: DataClient,
  targets: readonly string[],
): Promise<Read<PassageCommentMentionReference[]>> =>
  eachInTurn(targets, async (target) => {
    const rows: PassageCommentMentionReference[] = [];
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const { data, error } = await client
        .from('comments')
        .select('uuid')
        .filter('mentions', 'cs', JSON.stringify([{ entity: target }]))
        .order('uuid', { ascending: true })
        .range(offset, offset + PAGE_SIZE - 1);
      if (error) return failed('comment mentions of passages', error);
      for (const row of data ?? []) {
        rows.push({ commentUuid: row.uuid as string, target });
      }
      if ((data?.length ?? 0) < PAGE_SIZE) return { data: rows };
    }
  });

/** Rows of `table` whose `passage_uuid` is one of `targets`, every page. */
const readByPassage = async <Row extends { passage_uuid: string }>(
  client: DataClient,
  table: string,
  columns: string,
  targets: readonly string[],
  what: string,
  filter?: { column: string; value: string },
): Promise<Read<Row[]>> => {
  const rows: Row[] = [];
  for (const batch of inBatches(targets)) {
    for (let offset = 0; ; offset += PAGE_SIZE) {
      let query = client.from(table).select(columns).in('passage_uuid', batch);
      if (filter) query = query.eq(filter.column, filter.value);
      const { data, error } = await query
        .order('uuid', { ascending: true })
        .range(offset, offset + PAGE_SIZE - 1);
      if (error) return failed(what, error);
      rows.push(...((data ?? []) as unknown as Row[]));
      if ((data?.length ?? 0) < PAGE_SIZE) break;
    }
  }
  return { data: rows };
};

const readCommentThreads = async (
  client: DataClient,
  targets: readonly string[],
): Promise<Read<PassageCommentThreadReference[]>> => {
  const marks = await readByPassage<{
    passage_uuid: string;
    content: unknown;
  }>(
    client,
    'passage_annotations',
    'uuid, passage_uuid, content',
    targets,
    'comment marks',
    { column: 'type', value: 'comment' },
  );
  if ('error' in marks) return marks;
  const anchors = marks.data.flatMap(({ passage_uuid, content }) => {
    const uuid = Array.isArray(content)
      ? (content as { uuid?: unknown }[]).find(
          (item) => typeof item?.uuid === 'string',
        )?.uuid
      : undefined;
    return typeof uuid === 'string' ? [{ uuid, target: passage_uuid }] : [];
  });

  // Threads written on the passages, marked or not: an unmarked one is placed
  // by its passage alone, so it has nowhere to go once the passage does.
  const written = await readCommentRows(client, 'entity_uuid', targets);
  if (!written) return { error: 'Failed to read comments' };

  // A mark may name a reply; its thread is the reply's root, which shares
  // the reply's scope.
  const known = new Set(written.map((row) => row.uuid));
  const unknown = [
    ...new Set(anchors.map(({ uuid }) => uuid).filter((u) => !known.has(u))),
  ];
  const named = unknown.length
    ? await readCommentRows(client, 'uuid', unknown)
    : [];
  if (!named) return { error: 'Failed to read comments' };
  const scopes = [
    ...new Set(
      named.filter((row) => row.parent_uuid).map((row) => row.entity_uuid),
    ),
  ];
  const scoped = scopes.length
    ? await readCommentRows(client, 'entity_uuid', scopes)
    : [];
  if (!scoped) return { error: 'Failed to read comments' };
  const byUuid = new Map(
    [...written, ...named, ...scoped].map((row) => [row.uuid, row]),
  );

  const seen = new Set<string>();
  const threads: PassageCommentThreadReference[] = [];
  const add = (threadUuid: string | undefined, target: string) => {
    if (!threadUuid || seen.has(threadUuid)) return;
    seen.add(threadUuid);
    threads.push({ threadUuid, target });
  };
  for (const { uuid, target } of anchors) add(rootUuidOf(uuid, byUuid), target);
  for (const row of written) {
    if (!row.parent_uuid) add(row.uuid, row.entity_uuid);
  }
  return { data: threads };
};

/**
 * Everything outside `passageUuids` that points at them: links from other
 * passages in any work, comment mentions, alignment rows, `folio_annotations`
 * rows, and the comment threads written on or marked in them.
 *
 * The one inventory of a passage's references. The delete warning, the save
 * (which deletes the endnote links and refuses what `folio_annotations`
 * blocks) and a future move that gives passages new uuids read it, so they
 * agree on what counts.
 */
export const readPassageReferences = async ({
  client,
  passageUuids,
}: {
  client: DataClient;
  passageUuids: readonly string[];
}): Promise<{ data: PassageReferences } | { error: string }> => {
  const targets = [...new Set(passageUuids)];
  if (!targets.length) {
    return {
      data: {
        links: [],
        commentMentions: [],
        alignments: [],
        folioAnnotations: [],
        comments: [],
      },
    };
  }

  const [links, commentMentions, alignments, folioAnnotations, comments] =
    await Promise.all([
      readLinks(client, targets),
      readCommentMentions(client, targets),
      readByPassage<{
        uuid: string;
        passage_uuid: string;
        toh: string | null;
        start_folio: string | null;
        end_folio: string | null;
      }>(
        client,
        'folio_annotations_passage_alignments',
        'uuid, passage_uuid, toh, start_folio, end_folio',
        targets,
        'passage alignments',
      ),
      readByPassage<{ uuid: string; passage_uuid: string }>(
        client,
        'folio_annotations',
        'uuid, passage_uuid',
        targets,
        'folio annotations',
      ),
      readCommentThreads(client, targets),
    ]);
  if ('error' in links) return links;
  if ('error' in commentMentions) return commentMentions;
  if ('error' in alignments) return alignments;
  if ('error' in folioAnnotations) return folioAnnotations;
  if ('error' in comments) return comments;

  return {
    data: {
      links: links.data,
      commentMentions: commentMentions.data,
      alignments: alignments.data.map((row) => ({
        uuid: row.uuid,
        target: row.passage_uuid,
        toh: row.toh,
        startFolio: row.start_folio,
        endFolio: row.end_folio,
      })),
      folioAnnotations: folioAnnotations.data.map((row) => ({
        uuid: row.uuid,
        target: row.passage_uuid,
      })),
      comments: comments.data,
    },
  };
};
