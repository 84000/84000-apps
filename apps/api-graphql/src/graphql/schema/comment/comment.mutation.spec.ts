import type { GraphQLContext } from '../../context';
import { commentMutations } from './comment.mutation';

const mockHasPermission = jest.fn();
const mockCreateComment = jest.fn();
const mockReplyToComment = jest.fn();
const mockResolveComment = jest.fn();
const mockDeleteComment = jest.fn();
const mockCreateCommentAnchor = jest.fn();
const mockDeleteCommentAnchor = jest.fn();

jest.mock('@eightyfourthousand/data-access', () => ({
  ...jest.requireActual('@eightyfourthousand/data-access'),
  hasPermission: (args: unknown) => mockHasPermission(args),
  createComment: (args: unknown) => mockCreateComment(args),
  replyToComment: (args: unknown) => mockReplyToComment(args),
  resolveComment: (args: unknown) => mockResolveComment(args),
  deleteComment: (args: unknown) => mockDeleteComment(args),
  createCommentAnchor: (args: unknown) => mockCreateCommentAnchor(args),
  deleteCommentAnchor: (args: unknown) => mockDeleteCommentAnchor(args),
}));

const ctx = (role: 'manager' | 'reader' = 'manager') =>
  ({
    supabase: {},
    source: 'draft',
    session: {
      userId: 'u-1',
      email: `${role}@local.test`,
      claims: { role },
    },
    loaders: {
      commentMentionsByCommentUuid: { clear: jest.fn() },
    },
  }) as unknown as GraphQLContext;

describe('commentMutations permissions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('gates comment mutations on editor.read rather than editor.edit', async () => {
    mockHasPermission.mockResolvedValue(true);
    mockCreateComment.mockResolvedValue({ success: true });
    mockReplyToComment.mockResolvedValue({ success: true });
    mockResolveComment.mockResolvedValue({ success: true });
    mockDeleteComment.mockResolvedValue({ success: true, deletedUuids: ['c1'] });
    mockCreateCommentAnchor.mockResolvedValue({ success: true });
    mockDeleteCommentAnchor.mockResolvedValue({ success: true, uuid: 'a1' });

    await commentMutations.createComment(
      {},
      { input: { entityUuid: 'w1', entityType: 'work', content: 'Hi' } },
      ctx('manager'),
    );
    await commentMutations.replyToComment(
      {},
      { parentUuid: 'c1', content: 'Reply' },
      ctx('manager'),
    );
    await commentMutations.resolveComment(
      {},
      { uuid: 'c1', resolved: true },
      ctx('manager'),
    );
    await commentMutations.deleteComment({}, { uuid: 'c1' }, ctx('manager'));
    await commentMutations.createCommentAnchor(
      {},
      {
        input: {
          commentUuid: 'c1',
          passageUuid: 'p1',
          start: 0,
          end: 4,
        },
      },
      ctx('manager'),
    );
    await commentMutations.deleteCommentAnchor(
      {},
      { uuid: 'a1' },
      ctx('manager'),
    );

    expect(mockHasPermission).toHaveBeenCalledTimes(6);
    for (const [args] of mockHasPermission.mock.calls) {
      expect(args).toMatchObject({ permission: 'editor.read' });
    }
  });

  it('refuses callers without editor.read', async () => {
    mockHasPermission.mockResolvedValue(false);

    const created = await commentMutations.createComment(
      {},
      { input: { entityUuid: 'p1', entityType: 'passage', content: 'Hi' } },
      ctx('reader'),
    );
    expect(created).toEqual({
      success: false,
      error: 'Permission denied: editor.read required',
    });

    const anchored = await commentMutations.createCommentAnchor(
      {},
      {
        input: {
          commentUuid: 'c1',
          passageUuid: 'p1',
          start: 0,
          end: 4,
        },
      },
      ctx('reader'),
    );
    expect(anchored).toEqual({
      success: false,
      error: 'Permission denied: editor.read required',
    });

    expect(mockCreateComment).not.toHaveBeenCalled();
    expect(mockCreateCommentAnchor).not.toHaveBeenCalled();
  });
});
