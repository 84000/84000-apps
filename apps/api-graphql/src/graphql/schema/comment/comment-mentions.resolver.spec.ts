import type { Comment } from '@eightyfourthousand/data-access';
import type { GraphQLContext } from '../../context';
import { createCommentMentionLoader } from './comment.loader';
import { commentMentionsResolver } from './comment-mentions.resolver';
import { commentMutations } from './comment.mutation';

const mockMentions = jest.fn();
const mockUpdate = jest.fn();
jest.mock('@eightyfourthousand/data-access', () => ({
  ...jest.requireActual('@eightyfourthousand/data-access'),
  getCommentMentions: (args: unknown) => mockMentions(args),
  updateComment: (args: unknown) => mockUpdate(args),
}));
jest.mock('../../context', () => ({
  requireEditorEditPermission: async () => ({
    ok: true,
    session: { userId: 'u1' },
  }),
}));

const mention = (entity: string) => ({
  uuid: `m-${entity}`,
  entity,
  linkType: 'work',
  label: entity,
});

const ctx = (source: 'draft' | 'published' = 'draft') => {
  const supabase = {};
  return {
    supabase,
    source,
    loaders: {
      commentMentionsByCommentUuid: createCommentMentionLoader(
        supabase as never,
      ),
    },
  } as unknown as GraphQLContext;
};

const comment = (uuid: string) => ({ uuid }) as Comment;

beforeEach(() => jest.clearAllMocks());

describe('commentMentionsResolver', () => {
  it('reads the mentions of every comment in the request in one call', async () => {
    mockMentions.mockResolvedValue(new Map([['c1', [mention('w1')]]]));
    const context = ctx();

    const [first, second] = await Promise.all([
      commentMentionsResolver(comment('c1'), {}, context),
      commentMentionsResolver(comment('c2'), {}, context),
    ]);

    expect(mockMentions).toHaveBeenCalledTimes(1);
    expect(mockMentions).toHaveBeenCalledWith({
      client: context.supabase,
      commentUuids: ['c1', 'c2'],
    });
    expect(first).toEqual([mention('w1')]);
    expect(second).toEqual([]);
  });

  it('fails the field when the read fails, rather than reading no mentions', async () => {
    mockMentions.mockResolvedValue(null);
    const context = ctx();

    const results = await Promise.allSettled([
      commentMentionsResolver(comment('c1'), {}, context),
      commentMentionsResolver(comment('c2'), {}, context),
    ]);

    expect(mockMentions).toHaveBeenCalledTimes(1);
    expect(results.map((result) => result.status)).toEqual([
      'rejected',
      'rejected',
    ]);
  });
});

describe('comment writes', () => {
  it('return the mentions of the body just written, not ones read earlier', async () => {
    const context = ctx();
    mockMentions.mockResolvedValueOnce(new Map([['c1', [mention('w1')]]]));
    expect(await commentMentionsResolver(comment('c1'), {}, context)).toEqual([
      mention('w1'),
    ]);

    mockUpdate.mockResolvedValue({ success: true, comment: comment('c1') });
    mockMentions.mockResolvedValueOnce(new Map());
    const result = await commentMutations.updateComment(
      {},
      { uuid: 'c1', content: '<p>no mention</p>' },
      context,
    );

    expect(
      await commentMentionsResolver(result.comment as Comment, {}, context),
    ).toEqual([]);
    expect(mockMentions).toHaveBeenCalledTimes(2);
  });

  it('forget an edited comment even when it could not be read back', async () => {
    const context = ctx();
    mockMentions.mockResolvedValue(new Map());
    await commentMentionsResolver(comment('c1'), {}, context);

    mockUpdate.mockResolvedValue({ success: true });
    await commentMutations.updateComment(
      {},
      { uuid: 'c1', content: '<p>x</p>' },
      context,
    );
    await commentMentionsResolver(comment('c1'), {}, context);

    expect(mockMentions).toHaveBeenCalledTimes(2);
  });
});
