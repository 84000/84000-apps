import type { TaggedCommentWorkEntry } from '@eightyfourthousand/client-graphql';
import type { InvalidLink, Work } from '@eightyfourthousand/data-access';
import { parseToh } from '@eightyfourthousand/lib-utils';

/** One work on the Mentions tab. */
export type MentionWorkRow = {
  uuid: string;
  title: string;
  toh: string;
  tohSearch: string;
  /** Pending comments in the work. */
  pending: number;
  /** Pending comments whose target work is published; null until read. */
  targetPublished: number | null;
  /** Links whose target does not exist; null until the check is in. */
  invalid: number | null;
};

/** Which rows the Mentions tab shows. */
export type MentionFilter = 'all' | 'target-published' | 'invalid';

export const MENTION_FILTERS: readonly MentionFilter[] = [
  'all',
  'target-published',
  'invalid',
];

export const MENTION_FILTER_LABELS: Record<MentionFilter, string> = {
  all: 'All',
  'target-published': 'Target published',
  invalid: 'Invalid links',
};

/** Each work's invalid links, keyed by work uuid. */
export const invalidLinksByWork = (
  links: readonly InvalidLink[],
): Map<string, InvalidLink[]> => {
  const byWork = new Map<string, InvalidLink[]>();
  for (const link of links) {
    if (!link.work) continue;
    const list = byWork.get(link.work.uuid) ?? [];
    list.push(link);
    byWork.set(link.work.uuid, list);
  }
  return byWork;
};

/**
 * One row per work with pending comments or invalid links. Works with pending
 * comments keep the server's order (newest activity first); the rest follow.
 * A work missing from `works` still gets a row. An invalid link whose passage
 * could not be read has no work, so it is not counted.
 */
export const mentionWorkRows = ({
  works,
  tagged,
  targetPublished,
  invalid,
}: {
  works: Work[];
  tagged: TaggedCommentWorkEntry[];
  /** Null while the count is read. */
  targetPublished: Record<string, number> | null;
  /** Null while the invalid-link check runs. */
  invalid: Map<string, InvalidLink[]> | null;
}): MentionWorkRow[] => {
  const byUuid = new Map(works.map((work) => [work.uuid, work]));

  const row = (uuid: string, pending: number): MentionWorkRow => {
    const work = byUuid.get(uuid);
    const fallback = invalid?.get(uuid)?.[0]?.work;
    const tohs = work?.toh ?? (fallback?.toh ? [fallback.toh] : []);
    return {
      uuid,
      title: work?.title ?? fallback?.title ?? uuid,
      toh: parseToh(tohs.join(',')),
      tohSearch: tohs.join(' '),
      pending,
      targetPublished: targetPublished ? (targetPublished[uuid] ?? 0) : null,
      invalid: invalid ? (invalid.get(uuid)?.length ?? 0) : null,
    };
  };

  const rows = tagged.map(({ workUuid, count }) => row(workUuid, count));
  const listed = new Set(tagged.map(({ workUuid }) => workUuid));
  // A comment is placed by its mark, which can sit in another work than the
  // one it was written on.
  const others = [
    ...Object.keys(targetPublished ?? {}),
    ...(invalid?.keys() ?? []),
  ];
  for (const uuid of others) {
    if (listed.has(uuid)) continue;
    listed.add(uuid);
    rows.push(row(uuid, 0));
  }
  return rows;
};

/** Whether a row passes the filter. */
export const matchesMentionFilter = (
  row: MentionWorkRow,
  filter: MentionFilter,
): boolean => {
  if (filter === 'target-published') return (row.targetPublished ?? 0) > 0;
  if (filter === 'invalid') return (row.invalid ?? 0) > 0;
  return true;
};
