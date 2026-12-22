import { getTaggedCommentWorks } from './tagged';
import type { CommentDTO, DataClient } from '../types';

type Result = { data: unknown[] | null; error: { message: string } | null };

/** A thenable that also accepts the chained modifiers a read applies. */
const chain = (result: Result, filters: string[] = []) => {
  const builder = {
    select: () => builder,
    is: (column: string, value: unknown) => {
      filters.push(`${column} is ${value}`);
      return builder;
    },
    in: () => builder,
    order: () => builder,
    range: () => builder,
    then: (resolve: (value: Result) => unknown) =>
      Promise.resolve(result).then(resolve),
  };
  return builder;
};

const row = (overrides: Partial<CommentDTO> = {}): CommentDTO => ({
  uuid: 'root-1',
  entity_uuid: 'p1',
  entity_type: 'passage',
  content: '<p>Link Toh 123 once published</p>',
  user_uuid: 'u1',
  created_at: '2026-09-22T00:00:00Z',
  updated_at: '2026-09-22T00:00:00Z',
  parent_uuid: null,
  resolved_at: null,
  resolved_by: null,
  tags: [],
  ...overrides,
});

const fakeClient = ({
  tagged = [],
  scope = [],
  anchors = [],
  taggedError,
  anchorError,
  rpcCalls = [],
  filters = [],
}: {
  tagged?: (CommentDTO & { work_uuid: string })[];
  scope?: CommentDTO[];
  anchors?: { passage_uuid: string; target_uuid: string }[];
  taggedError?: { message: string };
  anchorError?: { message: string };
  rpcCalls?: { name: string; args: Record<string, unknown> }[];
  filters?: string[];
}) =>
  ({
    rpc: (name: string, args: Record<string, unknown>) => {
      rpcCalls.push({ name, args });
      return name === 'get_tagged_comments'
        ? chain(
            {
              data: taggedError ? null : tagged,
              error: taggedError ?? null,
            },
            filters,
          )
        : chain({
            data: anchorError ? null : anchors,
            error: anchorError ?? null,
          });
    },
    from: () => chain({ data: scope, error: null }),
  }) as unknown as DataClient;

describe('getTaggedCommentWorks', () => {
  it('counts per work, newest activity first, without reading threads', async () => {
    const rpcCalls: { name: string; args: Record<string, unknown> }[] = [];
    const client = fakeClient({
      rpcCalls,
      tagged: [
        {
          ...row({ uuid: 'a', created_at: '2026-09-01T00:00:00Z' }),
          work_uuid: 'w1',
        },
        {
          ...row({ uuid: 'b', created_at: '2026-09-02T00:00:00Z' }),
          work_uuid: 'w2',
        },
        {
          ...row({ uuid: 'c', created_at: '2026-09-03T00:00:00Z' }),
          work_uuid: 'w1',
        },
      ],
    });

    const works = await getTaggedCommentWorks({
      client,
      tag: ' Pending ',
      source: 'draft',
    });

    expect(works).toEqual([
      { workUuid: 'w1', count: 2, latestAt: '2026-09-03T00:00:00Z' },
      { workUuid: 'w2', count: 1, latestAt: '2026-09-02T00:00:00Z' },
    ]);
    expect(rpcCalls).toEqual([
      {
        name: 'get_tagged_comments',
        args: { p_tag: 'pending', p_work_uuid: null },
      },
    ]);
  });

  it('counts only open, top-level comments', async () => {
    const filters: string[] = [];
    await getTaggedCommentWorks({
      client: fakeClient({ filters }),
      tag: 'pending',
      source: 'draft',
    });

    expect(filters).toEqual(['parent_uuid is null', 'resolved_at is null']);
  });

  it('reads nothing for a published source', async () => {
    const rpcCalls: { name: string; args: Record<string, unknown> }[] = [];
    const client = fakeClient({ rpcCalls });

    expect(
      await getTaggedCommentWorks({
        client,
        tag: 'pending',
        source: 'published',
      }),
    ).toEqual([]);
    expect(rpcCalls).toEqual([]);
  });
});
