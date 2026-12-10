import type { GraphQLClient } from '../graphql-client';
import { getCommentsMentioning } from './get-comments-mentioning';

// The mappers' barrel reaches a TSX module this project's jest cannot parse.
jest.mock('../mappers', () => jest.requireActual('../mappers/comment'));

const comment = {
  uuid: 'c1',
  content: '<p>see toh251</p>',
  createdAt: '2026-12-10T00:00:00Z',
  updatedAt: null,
  resolvedAt: null,
  tags: ['pending'],
  replyCount: 2,
  author: { id: 'u1', displayName: 'Editor', avatarUrl: null },
  resolvedBy: null,
  mentions: [
    {
      uuid: 'm1',
      entity: 'w1',
      linkType: 'work',
      workUuid: 'w1',
      toh: 'toh251',
      label: 'toh251',
    },
    {
      uuid: 'm2',
      entity: 'gone',
      linkType: 'passage',
      workUuid: null,
      toh: null,
      label: '',
    },
  ],
};

const clientReturning = (commentsMentioning: unknown) =>
  ({
    request: jest.fn().mockResolvedValue({ commentsMentioning }),
  }) as unknown as GraphQLClient;

describe('getCommentsMentioning', () => {
  it('maps each comment, its mentions and where it sits', async () => {
    const client = clientReturning([
      { workUuid: 'w-host', passageUuid: null, comment },
    ]);

    const result = await getCommentsMentioning({
      client,
      toh: 'Toh 251',
      tag: 'pending',
    });

    expect(client.request).toHaveBeenCalledWith(expect.anything(), {
      workUuid: undefined,
      toh: 'Toh 251',
      tag: 'pending',
      resolved: undefined,
    });
    expect(result).toEqual([
      {
        workUuid: 'w-host',
        comment: expect.objectContaining({
          uuid: 'c1',
          replyCount: 2,
          mentions: [
            {
              uuid: 'm1',
              entity: 'w1',
              linkType: 'work',
              workUuid: 'w1',
              toh: 'toh251',
              label: 'toh251',
            },
            { uuid: 'm2', entity: 'gone', linkType: 'passage', label: '' },
          ],
        }),
      },
    ]);
  });

  it('is null when the read fails or the server reports failure', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(
      await getCommentsMentioning({ client: clientReturning(null), toh: '1' }),
    ).toBeNull();
    const failing = {
      request: jest.fn().mockRejectedValue(new Error('boom')),
    } as unknown as GraphQLClient;
    expect(
      await getCommentsMentioning({ client: failing, toh: '1' }),
    ).toBeNull();
  });
});
