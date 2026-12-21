import { type DataClient, normalizeCommentTag } from '../types';
import { DEFAULT_CONTENT_SOURCE, type ContentSource } from '../content-source';

const PAGE_SIZE = 1000;

/** One work's comments carrying a tag. */
export type TaggedCommentWork = {
  workUuid: string;
  count: number;
  /** When the newest of them was written. */
  latestAt: string;
};

type TaggedCommentWorkRow = {
  uuid: string;
  work_uuid: string;
  created_at: string;
};

/**
 * How many open, top-level comments carry `tag` in each work, newest activity
 * first, across the library. Resolved threads and replies are not counted.
 * Reads no threads, anchors or bodies.
 */
export const getTaggedCommentWorks = async ({
  client,
  tag,
  source = DEFAULT_CONTENT_SOURCE,
}: {
  client: DataClient;
  tag: string;
  source?: ContentSource;
}): Promise<TaggedCommentWork[]> => {
  const normalized = normalizeCommentTag(tag);
  if (source === 'published' || !normalized) return [];

  const works = new Map<string, TaggedCommentWork>();
  let offset = 0;
  let hasMore = true;

  while (hasMore) {
    const { data, error } = await client
      .rpc('get_tagged_comments', { p_tag: normalized, p_work_uuid: null })
      // PostgREST filters an RPC's rows only on columns the select names.
      .select('uuid, work_uuid, created_at, parent_uuid, resolved_at')
      .is('parent_uuid', null)
      .is('resolved_at', null)
      .order('created_at', { ascending: true })
      .order('uuid', { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);

    if (error) {
      console.error('Error reading tagged comment works:', error);
      return [];
    }

    const page = (data ?? []) as unknown as TaggedCommentWorkRow[];

    // Oldest first, so each row is the newest yet seen for its work.
    for (const row of page) {
      const work = works.get(row.work_uuid);
      if (work) {
        work.count += 1;
        work.latestAt = row.created_at;
      } else {
        works.set(row.work_uuid, {
          workUuid: row.work_uuid,
          count: 1,
          latestAt: row.created_at,
        });
      }
    }

    hasMore = page.length === PAGE_SIZE;
    offset += PAGE_SIZE;
  }

  return [...works.values()].sort(
    (a, b) => Date.parse(b.latestAt) - Date.parse(a.latestAt),
  );
};
