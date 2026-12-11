import { getCommentMentions, getCommentsMentioning } from './mentions';
import { resolveToh } from '../publications';
import type { CommentDTO, DataClient } from '../types';

jest.mock('../publications', () => ({ resolveToh: jest.fn() }));

type Result = { data: unknown[] | null; error: { message: string } | null };
type Call = { name: string; args: Record<string, unknown>; range: number[] };

const chain = (result: Result, call?: Call) => {
  const builder = {
    select: () => builder,
    in: () => builder,
    order: () => builder,
    range: (from: number, to: number) => {
      if (call) call.range = [from, to];
      return builder;
    },
    then: (resolve: (value: Result) => unknown) =>
      Promise.resolve(result).then(resolve),
  };
  return builder;
};

type MentioningRow = CommentDTO & {
  host_work_uuid: string | null;
  host_passage_uuid: string | null;
};

const comment = (overrides: Partial<MentioningRow> = {}) => ({
  uuid: 'c1',
  entity_uuid: 'p1',
  entity_type: 'passage',
  content: '<p>see</p>',
  user_uuid: 'u1',
  created_at: '2026-12-09T00:00:00Z',
  updated_at: '2026-12-09T00:00:00Z',
  parent_uuid: null,
  resolved_at: null,
  resolved_by: null,
  tags: [],
  host_work_uuid: 'w-host',
  host_passage_uuid: 'p1',
  ...overrides,
});

const fakeClient = ({
  rpc = {},
  replies = [],
  error,
}: {
  rpc?: Record<
    string,
    unknown[] | ((args: Record<string, unknown>) => unknown[])
  >;
  replies?: Partial<CommentDTO>[];
  error?: { message: string };
}) => {
  const calls: Call[] = [];
  const client = {
    rpc: (name: string, args: Record<string, unknown>) => {
      const call = { name, args, range: [] };
      calls.push(call);
      const rows = rpc[name];
      const data = typeof rows === 'function' ? rows(args) : (rows ?? []);
      return chain({ data: error ? null : data, error: error ?? null }, call);
    },
    from: () => chain({ data: replies, error: null }),
  } as unknown as DataClient;
  return { client, calls };
};

describe('getCommentMentions', () => {
  beforeEach(() =>
    jest.spyOn(console, 'error').mockImplementation(() => undefined),
  );
  afterEach(() => jest.restoreAllMocks());

  it('groups mentions by comment, in order, with absent fields left out', async () => {
    const { client, calls } = fakeClient({
      rpc: {
        get_comment_mentions: [
          {
            comment_uuid: 'c1',
            position: 0,
            uuid: 'm1',
            entity_uuid: 'w1',
            link_type: 'work',
            work_uuid: 'w1',
            toh: 'toh251',
            label: 'toh251',
          },
          {
            comment_uuid: 'c1',
            position: 1,
            uuid: 'm2',
            entity_uuid: 'gone',
            link_type: 'passage',
            work_uuid: null,
            toh: null,
            label: '',
          },
        ],
      },
    });

    const map = await getCommentMentions({
      client,
      commentUuids: ['c1', 'c2'],
    });

    expect(calls[0].args).toEqual({ p_comment_uuids: ['c1', 'c2'] });
    expect(map?.get('c1')).toEqual([
      {
        uuid: 'm1',
        entity: 'w1',
        linkType: 'work',
        workUuid: 'w1',
        toh: 'toh251',
        label: 'toh251',
      },
      { uuid: 'm2', entity: 'gone', linkType: 'passage', label: '' },
    ]);
    expect(map?.has('c2')).toBe(false);
  });

  it('asks for nothing when given no comments', async () => {
    const { client, calls } = fakeClient({});
    expect((await getCommentMentions({ client, commentUuids: [] }))?.size).toBe(
      0,
    );
    expect(calls).toEqual([]);
  });

  it('is null when the read fails, not empty', async () => {
    const { client } = fakeClient({ error: { message: 'boom' } });
    expect(await getCommentMentions({ client, commentUuids: ['c1'] })).toBe(
      null,
    );
  });
});

describe('getCommentsMentioning', () => {
  const resolve = resolveToh as jest.MockedFunction<typeof resolveToh>;
  const resolution = (workUuid: string) =>
    ({ workUuid }) as Awaited<ReturnType<typeof resolveToh>>[number];

  beforeEach(() => {
    resolve.mockReset();
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it('reads by work uuid, with where each comment sits and its replies', async () => {
    const { client, calls } = fakeClient({
      rpc: {
        get_mentioning_comments: [
          comment(),
          comment({
            uuid: 'c2',
            entity_type: 'glossary',
            entity_uuid: 'g1',
            host_passage_uuid: null,
          }),
        ],
      },
      replies: [{ uuid: 'r1', parent_uuid: 'c1' }],
    });

    const result = await getCommentsMentioning({
      client,
      workUuid: 'w1',
      tag: ' Pending ',
      resolved: false,
    });

    expect(calls[0].args).toEqual({
      p_work_uuid: 'w1',
      p_tag: 'pending',
      p_resolved: false,
    });
    expect(result).toEqual([
      {
        comment: expect.objectContaining({ uuid: 'c1', replyCount: 1 }),
        workUuid: 'w-host',
        passageUuid: 'p1',
      },
      {
        comment: expect.objectContaining({
          uuid: 'c2',
          entityType: 'glossary',
          replyCount: 0,
        }),
        workUuid: 'w-host',
      },
    ]);
    expect(result?.[0].comment).not.toHaveProperty('host_work_uuid');
  });

  it('resolves a Toh, and lists a comment once across the works it names', async () => {
    resolve.mockResolvedValue([resolution('w1'), resolution('w2')]);
    const { client, calls } = fakeClient({
      rpc: {
        get_mentioning_comments: (args) =>
          args['p_work_uuid'] === 'w1'
            ? [comment({ uuid: 'c2', created_at: '2026-12-10T00:00:00Z' })]
            : [
                comment({ uuid: 'c2', created_at: '2026-12-10T00:00:00Z' }),
                comment(),
              ],
      },
    });

    const result = await getCommentsMentioning({ client, toh: 'Toh 3887' });

    expect(resolve).toHaveBeenCalledWith({ client, toh: 'Toh 3887' });
    expect(calls.map((c) => c.args['p_work_uuid'])).toEqual(['w1', 'w2']);
    expect(result?.map((r) => r.comment.uuid)).toEqual(['c1', 'c2']);
  });

  it('keeps only the named work when given both a Toh and a work uuid', async () => {
    resolve.mockResolvedValue([resolution('w1')]);
    const { client, calls } = fakeClient({});
    expect(
      await getCommentsMentioning({ client, toh: 'toh1', workUuid: 'w2' }),
    ).toEqual([]);
    expect(calls).toEqual([]);
  });

  it('is empty for an unknown Toh, the published source, or no work at all', async () => {
    resolve.mockResolvedValue([]);
    const { client, calls } = fakeClient({});
    expect(await getCommentsMentioning({ client, toh: 'toh99999' })).toEqual(
      [],
    );
    expect(
      await getCommentsMentioning({
        client,
        workUuid: 'w1',
        source: 'published',
      }),
    ).toEqual([]);
    expect(await getCommentsMentioning({ client })).toEqual([]);
    expect(
      await getCommentsMentioning({ client, workUuid: 'w1', tag: ' ' }),
    ).toEqual([]);
    expect(calls).toEqual([]);
  });

  it('is null when a read fails', async () => {
    const { client } = fakeClient({ error: { message: 'boom' } });
    expect(await getCommentsMentioning({ client, workUuid: 'w1' })).toBeNull();
  });
});
