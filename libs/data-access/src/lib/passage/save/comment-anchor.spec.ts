import { createCommentAnchor, deleteCommentAnchor } from './comment-anchor';
import type { DataClient } from '../../types';

jest.mock('../../auth', () => ({
  hasPermission: jest.fn(),
}));

import { hasPermission } from '../../auth';

const mockHasPermission = hasPermission as jest.MockedFunction<
  typeof hasPermission
>;

type TableRow = Record<string, unknown>;

const makeClient = ({
  comments = [],
  passages = [],
  annotations = [],
  insertError = null,
  deleteError = null,
  deleteReturnsEmpty = false,
}: {
  comments?: TableRow[];
  passages?: TableRow[];
  annotations?: TableRow[];
  insertError?: { message: string } | null;
  deleteError?: { message: string } | null;
  deleteReturnsEmpty?: boolean;
}) => {
  const inserted: TableRow[] = [];
  const deleted: string[] = [];

  const from = jest.fn((table: string) => {
    if (table === 'comments') {
      return {
        select: () => ({
          in: (_col: string, values: string[]) => ({
            order: () => ({
              order: () => ({
                range: async () => ({
                  data: comments.filter((c) =>
                    values.includes(c.uuid as string),
                  ),
                  error: null,
                }),
              }),
            }),
          }),
        }),
      };
    }

    if (table === 'passages') {
      return {
        select: () => ({
          eq: (_col: string, val: string) => ({
            maybeSingle: async () => ({
              data: passages.find((p) => p.uuid === val) ?? null,
              error: null,
            }),
          }),
        }),
      };
    }

    if (table === 'passage_annotations') {
      return {
        select: () => ({
          eq: (_col: string, val: string) => ({
            maybeSingle: async () => ({
              data: annotations.find((a) => a.uuid === val) ?? null,
              error: null,
            }),
          }),
        }),
        insert: (row: TableRow) => {
          inserted.push(row);
          return {
            select: () => ({
              single: async () =>
                insertError
                  ? { data: null, error: insertError }
                  : { data: row, error: null },
            }),
          };
        },
        delete: () => {
          let targetUuid = '';
          let targetType = '';
          const chain = {
            eq: (col: string, val: string) => {
              if (col === 'uuid') targetUuid = val;
              if (col === 'type') targetType = val;
              return chain;
            },
            select: async () => {
              if (deleteError) return { data: null, error: deleteError };
              if (deleteReturnsEmpty) return { data: [], error: null };
              const matched = annotations.filter(
                (a) => a.uuid === targetUuid && a.type === targetType,
              );
              matched.forEach((a) => deleted.push(a.uuid as string));
              return {
                data: matched.map((a) => ({ uuid: a.uuid })),
                error: null,
              };
            },
          };
          return chain;
        },
      };
    }

    throw new Error(`Unexpected table ${table}`);
  });

  return {
    client: { from } as unknown as DataClient,
    inserted,
    deleted,
  };
};

describe('createCommentAnchor', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('inserts a single type=comment annotation for a valid range', async () => {
    const { client, inserted } = makeClient({
      comments: [{ uuid: 'c-1', parent_uuid: null, user_uuid: 'u-1' }],
      passages: [{ uuid: 'p-1', label: '1.1', content: 'Hello world' }],
    });

    const result = await createCommentAnchor({
      client,
      commentUuid: 'c-1',
      passageUuid: 'p-1',
      start: 6,
      end: 11,
      toh: 'toh1',
    });

    expect(result.success).toBe(true);
    expect(result.anchor).toMatchObject({
      passageUuid: 'p-1',
      passageLabel: '1.1',
      start: 6,
      end: 11,
      text: 'world',
    });
    expect(inserted).toHaveLength(1);
    expect(inserted[0]).toMatchObject({
      passage_uuid: 'p-1',
      type: 'comment',
      start: 6,
      end: 11,
      content: [{ uuid: 'c-1' }],
      toh: 'toh1',
    });
  });

  it('rejects empty, negative, or out-of-range offsets', async () => {
    const { client, inserted } = makeClient({
      comments: [{ uuid: 'c-1', parent_uuid: null, user_uuid: 'u-1' }],
      passages: [{ uuid: 'p-1', label: '1.1', content: 'Hi' }],
    });

    const empty = await createCommentAnchor({
      client,
      commentUuid: 'c-1',
      passageUuid: 'p-1',
      start: 1,
      end: 1,
    });
    expect(empty.success).toBe(false);

    const outOfRange = await createCommentAnchor({
      client,
      commentUuid: 'c-1',
      passageUuid: 'p-1',
      start: 0,
      end: 5,
    });
    expect(outOfRange.success).toBe(false);
    expect(inserted).toHaveLength(0);
  });

  it('rejects anchoring onto a reply instead of a thread root', async () => {
    const { client, inserted } = makeClient({
      comments: [{ uuid: 'c-reply', parent_uuid: 'c-root', user_uuid: 'u-1' }],
      passages: [{ uuid: 'p-1', label: '1.1', content: 'Hello' }],
    });

    const result = await createCommentAnchor({
      client,
      commentUuid: 'c-reply',
      passageUuid: 'p-1',
      start: 0,
      end: 5,
    });

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/reply/);
    expect(inserted).toHaveLength(0);
  });
});

describe('deleteCommentAnchor', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('refuses non-comment annotations', async () => {
    const { client, deleted } = makeClient({
      annotations: [{ uuid: 'a-1', type: 'span', content: [] }],
    });

    const result = await deleteCommentAnchor({
      client,
      uuid: 'a-1',
      userUuid: 'u-manager',
    });

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/only comment anchors/i);
    expect(deleted).toEqual([]);
  });

  it('allows the comment author to delete their anchor without editor.edit', async () => {
    const { client, deleted } = makeClient({
      comments: [{ uuid: 'c-1', user_uuid: 'u-manager' }],
      annotations: [
        { uuid: 'a-1', type: 'comment', content: [{ uuid: 'c-1' }] },
      ],
    });

    const result = await deleteCommentAnchor({
      client,
      uuid: 'a-1',
      userUuid: 'u-manager',
    });

    expect(result).toEqual({ success: true, uuid: 'a-1' });
    expect(deleted).toEqual(['a-1']);
    expect(mockHasPermission).not.toHaveBeenCalled();
  });

  it('refuses a non-author without editor.edit, and allows an editor', async () => {
    const { client, deleted } = makeClient({
      comments: [{ uuid: 'c-1', user_uuid: 'u-editor' }],
      annotations: [
        { uuid: 'a-1', type: 'comment', content: [{ uuid: 'c-1' }] },
      ],
    });

    mockHasPermission.mockResolvedValueOnce(false);
    const denied = await deleteCommentAnchor({
      client,
      uuid: 'a-1',
      userUuid: 'u-manager',
    });
    expect(denied.success).toBe(false);
    expect(deleted).toEqual([]);

    mockHasPermission.mockResolvedValueOnce(true);
    const allowed = await deleteCommentAnchor({
      client,
      uuid: 'a-1',
      userUuid: 'u-other-editor',
    });
    expect(allowed).toEqual({ success: true, uuid: 'a-1' });
    expect(deleted).toEqual(['a-1']);
  });
});
