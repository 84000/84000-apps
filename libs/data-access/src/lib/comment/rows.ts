import {
  COMMENT_COLUMNS,
  type CommentDTO,
  type CommentEntityType,
  type DataClient,
} from '../types';

/** Resolve the polymorphic comments.entity_uuid for reads and writes. */
export const ENTITY_TABLES: Record<CommentEntityType, string> = {
  passage: 'passages',
  bibliography: 'bibliographies',
  glossary: 'glossaries',
  work: 'works',
};

const UUID_BATCH_SIZE = 200;
const PAGE_SIZE = 1000;

/**
 * Pages a `comments` read until a short page, batching the uuid list.
 *
 * Neither cap surfaces as an error: PostgREST truncates a read at 1000 rows and
 * rejects a URL over ~16KB (`postgrest-silent-limits`).
 */
export const readCommentRows = async (
  client: DataClient,
  column: 'uuid' | 'entity_uuid',
  values: readonly string[],
): Promise<CommentDTO[] | null> => {
  const rows: CommentDTO[] = [];

  for (let i = 0; i < values.length; i += UUID_BATCH_SIZE) {
    const batch = values.slice(i, i + UUID_BATCH_SIZE) as string[];
    let offset = 0;
    let hasMore = true;

    while (hasMore) {
      const { data, error } = await client
        .from('comments')
        .select(COMMENT_COLUMNS)
        .in(column, batch)
        // A total order is required for stable paging; without the primary key
        // as a final tiebreaker, pages can skip and repeat rows.
        .order('created_at', { ascending: true })
        .order('uuid', { ascending: true })
        .range(offset, offset + PAGE_SIZE - 1);

      if (error) {
        console.error('Error batch loading comments:', error);
        return null;
      }

      rows.push(...((data ?? []) as unknown as CommentDTO[]));
      hasMore = (data?.length ?? 0) === PAGE_SIZE;
      offset += PAGE_SIZE;
    }
  }

  return rows;
};

/**
 * Walks from `uuid` to its thread root within `rows`.
 *
 * Returns undefined where the chain cycles or leaves the set. `parent_uuid` is
 * a plain self-reference with no cycle constraint, and a cycle stores through
 * ordinary statements; the readers survive one but yield no thread, because no
 * comment in a cycle is a root.
 *
 * Pass a map keyed by uuid when walking many comments over the same rows;
 * an array is indexed on every call.
 */
export const rootUuidOf = <
  Row extends Pick<CommentDTO, 'uuid' | 'parent_uuid'>,
>(
  uuid: string,
  rows: Row[] | ReadonlyMap<string, Row>,
): string | undefined => {
  const byUuid = Array.isArray(rows)
    ? new Map(rows.map((row) => [row.uuid, row]))
    : rows;
  const seen = new Set<string>([uuid]);
  let row = byUuid.get(uuid);

  while (row?.parent_uuid) {
    if (seen.has(row.parent_uuid)) return undefined;
    seen.add(row.parent_uuid);
    row = byUuid.get(row.parent_uuid);
  }

  return row?.uuid;
};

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

/** Group work summaries once for both the editor panel and detailed reads. */
export const readWorkCommentGroups = async (
  client: DataClient,
  workUuid: string,
) => {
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
  const groups = rows
    .filter((row) => !row.parent_uuid)
    .map((root) => ({
      root,
      members: [] as WorkCommentRow[],
      tags: new Set<string>(),
    }));
  const byRoot = new Map(groups.map((group) => [group.root.uuid, group]));
  for (const row of rows) {
    const root = rootUuidOf(row.uuid, byUuid);
    const group = root && byRoot.get(root);
    if (!group) continue;
    group.members.push(row);
    for (const tag of row.tags ?? []) group.tags.add(tag);
  }
  return groups;
};
