import type { GraphQLClient } from '../graphql-client';
import { getGlossaryComments } from './get-glossary-comments';

// The mappers' barrel reaches a TSX module this project's jest cannot parse.
jest.mock('../mappers', () => ({
  commentsFromGraphQL: (comments: unknown[]) => comments,
}));

const thread = (uuid: string) => ({
  uuid,
  content: '<p>Why?</p>',
  createdAt: '2026-12-07T00:00:00Z',
  updatedAt: null,
  resolvedAt: null,
  tags: [],
  replyCount: 0,
  author: { id: 'u1', displayName: 'Editor', avatarUrl: null },
  resolvedBy: null,
  replies: [],
});

const clientReturning = (glossaryComments: unknown[]) =>
  ({
    request: jest.fn().mockResolvedValue({
      work: { uuid: 'w1', glossaryComments },
    }),
  }) as unknown as GraphQLClient;

describe('getGlossaryComments', () => {
  it("places each thread at its marks in the entry's definition", async () => {
    const client = clientReturning([
      {
        uuid: 'g1',
        label: 'Indra',
        anchors: [
          { uuid: 'a1', comment: 't2', start: 8, end: 16 },
          { uuid: 'a2', comment: 't2', start: 20, end: 24 },
        ],
        comments: [thread('t1'), thread('t2')],
      },
    ]);

    const [entry] = await getGlossaryComments({ client, workUuid: 'w1' });

    expect(entry.type).toBe('glossary');
    expect(entry.unanchored).toEqual([]);
    expect(
      entry.anchored.map(({ thread, anchors }) => [thread.uuid, anchors]),
    ).toEqual([
      ['t1', []],
      [
        't2',
        [
          { uuid: 'a1', start: 8, end: 16, passageUuid: 'g1' },
          { uuid: 'a2', start: 20, end: 24, passageUuid: 'g1' },
        ],
      ],
    ]);
  });
});
