import { getWorkCommentThreads } from './work';
import type { CommentDTO, DataClient } from '../types';

type Result = { data: unknown[] | null; error: { message: string } | null };

const chain = (result: Result) => {
  const builder = {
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
  content: '<p>Comment</p>',
  user_uuid: 'u1',
  created_at: '2026-12-09T00:00:00Z',
  updated_at: '2026-12-09T00:00:00Z',
  parent_uuid: null,
  resolved_at: null,
  resolved_by: null,
  tags: [],
  ...overrides,
});

const fakeClient = ({
  comments = [],
  anchors = [],
  commentsError,
  anchorError,
}: {
  comments?: CommentDTO[];
  anchors?: { passage_uuid: string; target_uuid: string }[];
  commentsError?: { message: string };
  anchorError?: { message: string };
}) =>
  ({
    rpc: (name: string) =>
      name === 'get_work_comments'
        ? chain({
            data: commentsError ? null : comments,
            error: commentsError ?? null,
          })
        : chain({
            data: anchorError ? null : anchors,
            error: anchorError ?? null,
          }),
  }) as unknown as DataClient;

describe('getWorkCommentThreads', () => {
  beforeEach(() =>
    jest.spyOn(console, 'error').mockImplementation(() => undefined),
  );
  afterEach(() => jest.restoreAllMocks());

  it('places each thread at its anchors and gathers tags from its replies', async () => {
    const client = fakeClient({
      comments: [
        row({ tags: ['pending'] }),
        row({ uuid: 'reply-1', parent_uuid: 'root-1', tags: ['query'] }),
        row({ uuid: 'reply-2', parent_uuid: 'reply-1', tags: ['pending'] }),
      ],
      anchors: [
        { passage_uuid: 'p2', target_uuid: 'root-1' },
        { passage_uuid: 'p3', target_uuid: 'root-1' },
      ],
    });

    expect(
      await getWorkCommentThreads({ client, workUuid: 'w1', source: 'draft' }),
    ).toEqual([
      {
        threadUuid: 'root-1',
        entityType: 'passage',
        entityUuid: 'p1',
        passageUuids: ['p2', 'p3'],
        anchored: true,
        tags: ['pending', 'query'],
      },
    ]);
  });

  it('places an unanchored passage thread on the passage it was written on', async () => {
    const client = fakeClient({
      comments: [
        row({ resolved_at: '2026-12-09T01:00:00Z', resolved_by: 'u1' }),
      ],
    });

    expect(
      await getWorkCommentThreads({ client, workUuid: 'w1', source: 'draft' }),
    ).toEqual([
      expect.objectContaining({
        passageUuids: ['p1'],
        anchored: false,
        resolvedAt: '2026-12-09T01:00:00Z',
      }),
    ]);
  });

  it('gives bibliography and glossary threads no passages', async () => {
    const client = fakeClient({
      comments: [
        row({ uuid: 'b', entity_type: 'bibliography', entity_uuid: 'bib1' }),
        row({ uuid: 'g', entity_type: 'glossary', entity_uuid: 'gl1' }),
      ],
    });

    const threads = await getWorkCommentThreads({
      client,
      workUuid: 'w1',
      source: 'draft',
    });
    expect(
      threads?.map(({ entityType, passageUuids }) => ({
        entityType,
        passageUuids,
      })),
    ).toEqual([
      { entityType: 'bibliography', passageUuids: [] },
      { entityType: 'glossary', passageUuids: [] },
    ]);
  });

  it('reads nothing for the published source', async () => {
    const client = fakeClient({ comments: [row()] });
    expect(
      await getWorkCommentThreads({
        client,
        workUuid: 'w1',
        source: 'published',
      }),
    ).toEqual([]);
  });

  it('is null when a read fails', async () => {
    expect(
      await getWorkCommentThreads({
        client: fakeClient({ commentsError: { message: 'boom' } }),
        workUuid: 'w1',
        source: 'draft',
      }),
    ).toBeNull();
    expect(
      await getWorkCommentThreads({
        client: fakeClient({
          comments: [row()],
          anchorError: { message: 'boom' },
        }),
        workUuid: 'w1',
        source: 'draft',
      }),
    ).toBeNull();
  });
});
