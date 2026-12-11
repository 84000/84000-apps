import type { CommentDTO, CommentMention, DataClient } from '../types';
import { getCommentAnchors } from './anchors';
import {
  getCommentThreadDetail,
  getMentioningCommentDetails,
  getWorkCommentDetails,
  resolveCommentWorks,
} from './details';
import * as anchorsMod from './anchors';
import * as mentionsMod from './mentions';
import * as rowsMod from './rows';
import * as publicationsMod from '../publications';

const makeRow = (overrides: Partial<CommentDTO> = {}): CommentDTO => ({
  uuid: '11111111-1111-4111-8111-111111111111',
  entity_uuid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  entity_type: 'passage',
  content: '<p>Check <a href="/entity/work/w2">Toh 3887</a></p>',
  user_uuid: '99999999-9999-4999-8999-999999999999',
  created_at: '2026-12-10T00:00:00.000Z',
  updated_at: '2026-12-10T00:00:00.000Z',
  parent_uuid: null,
  resolved_at: null,
  resolved_by: null,
  tags: ['pending'],
  ...overrides,
});

const makeWorkRpcClient = (pages: unknown[][]): DataClient => {
  let pageIndex = 0;
  return {
    rpc: jest.fn(() => {
      const chain = {
        order: () => chain,
        range: async () => ({
          data: pages[pageIndex++] ?? [],
          error: null,
        }),
      };
      return chain;
    }),
  } as unknown as DataClient;
};

describe('getCommentAnchors', () => {
  afterEach(() => jest.restoreAllMocks());

  it('returns empty map for published source without querying', async () => {
    const rpc = jest.fn();
    const client = { rpc } as unknown as DataClient;
    const result = await getCommentAnchors({
      client,
      commentUuids: ['c1'],
      source: 'published',
    });
    expect(result).toEqual(new Map());
    expect(rpc).not.toHaveBeenCalled();
  });

  it('extracts sorted anchors with passage label and sliced text', async () => {
    const rpc = jest.fn(() => {
      const chain = {
        order: () => chain,
        range: async () => ({
          data: [
            { target_uuid: 'c1', passage_uuid: 'p2' },
            { target_uuid: 'c1', passage_uuid: 'p1' },
          ],
          error: null,
        }),
      };
      return chain;
    });
    const from = jest.fn((table: string) => {
      if (table === 'passages') {
        return {
          select: () => ({
            in: async () => ({
              data: [
                {
                  uuid: 'p2',
                  label: '1.2',
                  content: 'See Toh 3887 here',
                  sort: 20,
                },
                {
                  uuid: 'p1',
                  label: 'i.7',
                  content: 'Madhyamakaloka (Toh 3887)',
                  sort: 10,
                },
              ],
              error: null,
            }),
          }),
        };
      }
      const chain = {
        select: () => chain,
        eq: () => chain,
        in: () => chain,
        order: () => chain,
        range: async () => ({
          data: [
            {
              uuid: 'a2',
              passage_uuid: 'p2',
              type: 'comment',
              start: 4,
              end: 12,
              content: [{ uuid: 'c1' }],
            },
            {
              uuid: 'a1',
              passage_uuid: 'p1',
              type: 'comment',
              start: 20,
              end: 24,
              content: [{ uuid: 'c1' }],
            },
            {
              uuid: 'a-other',
              passage_uuid: 'p1',
              type: 'comment',
              start: 0,
              end: 3,
              content: [{ uuid: 'c-unwanted' }],
            },
          ],
          error: null,
        }),
      };
      return chain;
    });

    const result = await getCommentAnchors({
      client: { rpc, from } as unknown as DataClient,
      commentUuids: ['c1'],
      source: 'draft',
    });

    expect(result?.get('c1')).toEqual([
      {
        annotationUuid: 'a1',
        passageUuid: 'p1',
        passageLabel: 'i.7',
        start: 20,
        end: 24,
        text: '3887',
      },
      {
        annotationUuid: 'a2',
        passageUuid: 'p2',
        passageLabel: '1.2',
        start: 4,
        end: 12,
        text: 'Toh 3887',
      },
    ]);
  });
});

describe('getWorkCommentDetails', () => {
  afterEach(() => jest.restoreAllMocks());

  it('aggregates reply tags, filters by tag/resolved, handles cycles, and keeps bib/glossary unanchored', async () => {
    const root1 = makeRow({
      uuid: '11111111-1111-4111-8111-111111111111',
      tags: [],
      resolved_at: null,
    });
    const reply1 = makeRow({
      uuid: '22222222-2222-4222-8222-222222222222',
      parent_uuid: root1.uuid,
      tags: ['pending'],
      content: '<p>Reply noting Toh 3887</p>',
      created_at: '2026-12-10T01:00:00.000Z',
    });
    const bibRoot = makeRow({
      uuid: '33333333-3333-4333-8333-333333333333',
      entity_type: 'bibliography',
      entity_uuid: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      tags: ['pending'],
      created_at: '2026-12-10T02:00:00.000Z',
    });
    const resolvedRoot = makeRow({
      uuid: '44444444-4444-4444-8444-444444444444',
      tags: ['pending'],
      resolved_at: '2026-12-10T03:00:00.000Z',
    });
    const cycleA = makeRow({
      uuid: '55555555-5555-4555-8555-555555555555',
      parent_uuid: '66666666-6666-4666-8666-666666666666',
      tags: ['pending'],
    });
    const cycleB = makeRow({
      uuid: '66666666-6666-4666-8666-666666666666',
      parent_uuid: '55555555-5555-4555-8555-555555555555',
      tags: ['pending'],
    });

    const client = makeWorkRpcClient([
      [root1, reply1, bibRoot, resolvedRoot, cycleA, cycleB],
    ]);

    jest
      .spyOn(rowsMod, 'readCommentRows')
      .mockResolvedValue([root1, reply1, bibRoot]);
    const mention: CommentMention = {
      uuid: 'm1',
      entity: 'w2',
      linkType: 'work',
      workUuid: 'w2',
      toh: 'toh3887',
      label: 'Toh 3887',
    };
    jest
      .spyOn(mentionsMod, 'getCommentMentions')
      .mockResolvedValue(new Map([[root1.uuid, [mention]]]));
    jest.spyOn(anchorsMod, 'getCommentAnchors').mockResolvedValue(
      new Map([
        [
          root1.uuid,
          [
            {
              annotationUuid: 'a1',
              passageUuid: root1.entity_uuid,
              passageLabel: 'i.7',
              start: 10,
              end: 14,
              text: '3887',
            },
          ],
        ],
      ]),
    );

    const threads = await getWorkCommentDetails({
      client,
      workUuid: 'w1',
      tag: 'Pending',
      resolved: false,
    });

    expect(threads).toHaveLength(2);
    expect(threads?.[0]).toMatchObject({
      uuid: root1.uuid,
      rootTags: [],
      matchedCommentUuids: [reply1.uuid],
      tags: ['pending'],
      resolved: false,
      body: 'Check Toh 3887',
      mentions: [mention],
      anchors: [
        {
          annotationUuid: 'a1',
          passageUuid: root1.entity_uuid,
          passageLabel: 'i.7',
          start: 10,
          end: 14,
          text: '3887',
        },
      ],
      replies: [
        {
          uuid: reply1.uuid,
          body: 'Reply noting Toh 3887',
          tags: ['pending'],
        },
      ],
    });
    expect(threads?.[1]).toMatchObject({
      uuid: bibRoot.uuid,
      entityType: 'bibliography',
      anchors: [],
    });
  });
});

describe('getMentioningCommentDetails', () => {
  afterEach(() => jest.restoreAllMocks());

  it('deduplicates hits in the same thread and attaches source work metadata', async () => {
    const root = makeRow({ uuid: '11111111-1111-4111-8111-111111111111' });
    const reply = makeRow({
      uuid: '22222222-2222-4222-8222-222222222222',
      parent_uuid: root.uuid,
      created_at: '2026-12-10T01:00:00.000Z',
    });

    jest.spyOn(mentionsMod, 'getCommentsMentioning').mockResolvedValue([
      {
        comment: {
          uuid: root.uuid,
          entityUuid: root.entity_uuid,
          entityType: 'passage',
          content: root.content,
          userUuid: root.user_uuid,
          createdAt: root.created_at,
          updatedAt: root.updated_at,
          tags: ['pending'],
          replyCount: 1,
        },
        workUuid: 'w-source',
        passageUuid: root.entity_uuid,
      },
      {
        comment: {
          uuid: reply.uuid,
          entityUuid: reply.entity_uuid,
          entityType: 'passage',
          content: reply.content,
          userUuid: reply.user_uuid,
          createdAt: reply.created_at,
          updatedAt: reply.updated_at,
          parentUuid: root.uuid,
          tags: ['pending'],
          replyCount: 0,
        },
        workUuid: 'w-source',
        passageUuid: root.entity_uuid,
      },
    ]);
    jest.spyOn(rowsMod, 'readCommentRows').mockResolvedValue([root, reply]);
    jest.spyOn(mentionsMod, 'getCommentMentions').mockResolvedValue(new Map());
    jest.spyOn(anchorsMod, 'getCommentAnchors').mockResolvedValue(new Map());

    const client = {
      from: jest.fn(() => ({
        select: () => ({
          in: async () => ({
            data: [
              { uuid: 'w-source', toh: 'toh60', title: 'Test Work Sixty' },
            ],
            error: null,
          }),
        }),
      })),
    } as unknown as DataClient;

    const results = await getMentioningCommentDetails({
      client,
      workUuids: ['w-target'],
      tag: 'pending',
      resolved: false,
    });

    expect(results).toHaveLength(1);
    expect(results?.[0]).toMatchObject({
      uuid: root.uuid,
      matchedCommentUuids: [root.uuid, reply.uuid],
      work: { uuid: 'w-source', toh: 'toh60', title: 'Test Work Sixty' },
    });
    expect(results?.[0].replies).toHaveLength(1);
  });

  it('drops cyclic comments and their descendants without hanging or duplicating', async () => {
    const cycleA = makeRow({
      uuid: '11111111-1111-4111-8111-111111111111',
      parent_uuid: '22222222-2222-4222-8222-222222222222',
    });
    const cycleB = makeRow({
      uuid: '22222222-2222-4222-8222-222222222222',
      parent_uuid: '11111111-1111-4111-8111-111111111111',
    });
    const childOfCycle = makeRow({
      uuid: '33333333-3333-4333-8333-333333333333',
      parent_uuid: cycleA.uuid,
    });

    jest.spyOn(mentionsMod, 'getCommentsMentioning').mockResolvedValue([
      {
        comment: {
          uuid: childOfCycle.uuid,
          entityUuid: childOfCycle.entity_uuid,
          entityType: 'passage',
          content: childOfCycle.content,
          userUuid: childOfCycle.user_uuid,
          createdAt: childOfCycle.created_at,
          updatedAt: childOfCycle.updated_at,
          parentUuid: cycleA.uuid,
          tags: ['pending'],
          replyCount: 0,
        },
        workUuid: 'w-source',
      },
      {
        comment: {
          uuid: cycleA.uuid,
          entityUuid: cycleA.entity_uuid,
          entityType: 'passage',
          content: cycleA.content,
          userUuid: cycleA.user_uuid,
          createdAt: cycleA.created_at,
          updatedAt: cycleA.updated_at,
          parentUuid: cycleB.uuid,
          tags: ['pending'],
          replyCount: 2,
        },
        workUuid: 'w-source',
      },
    ]);
    jest
      .spyOn(rowsMod, 'readCommentRows')
      .mockResolvedValue([cycleA, cycleB, childOfCycle]);
    jest.spyOn(mentionsMod, 'getCommentMentions').mockResolvedValue(new Map());
    jest.spyOn(anchorsMod, 'getCommentAnchors').mockResolvedValue(new Map());

    const results = await getMentioningCommentDetails({
      client: { from: jest.fn() } as unknown as DataClient,
      workUuids: ['w-target'],
      tag: 'pending',
      resolved: false,
    });

    expect(results).toEqual([]);
  });
});

describe('getCommentThreadDetail and resolveCommentWorks', () => {
  afterEach(() => jest.restoreAllMocks());

  it('lifts a reply UUID to its root thread and attaches host work metadata', async () => {
    const root = makeRow({ uuid: '11111111-1111-4111-8111-111111111111' });
    const reply = makeRow({
      uuid: '22222222-2222-4222-8222-222222222222',
      parent_uuid: root.uuid,
    });

    jest
      .spyOn(rowsMod, 'readCommentRows')
      .mockResolvedValueOnce([reply])
      .mockResolvedValueOnce([root, reply]);
    jest.spyOn(mentionsMod, 'getCommentMentions').mockResolvedValue(new Map());
    jest.spyOn(anchorsMod, 'getCommentAnchors').mockResolvedValue(new Map());

    const client = {
      from: jest.fn((table: string) => {
        if (table === 'passages') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { work_uuid: 'w-host' },
                  error: null,
                }),
              }),
            }),
          };
        }
        return {
          select: () => ({
            in: async () => ({
              data: [{ uuid: 'w-host', toh: 'toh60', title: 'Host' }],
              error: null,
            }),
          }),
        };
      }),
    } as unknown as DataClient;

    const res = await getCommentThreadDetail({
      client,
      uuid: reply.uuid.toUpperCase(),
    });

    expect(res.status).toBe('found');
    if (res.status === 'found') {
      expect(res.thread.uuid).toBe(root.uuid);
      expect(res.thread.replies.map((r) => r.uuid)).toEqual([reply.uuid]);
      expect(res.thread.work).toEqual({
        uuid: 'w-host',
        toh: 'toh60',
        title: 'Host',
      });
    }
  });

  it('uses a folio’s own Toh and withholds conversion for shared folios', async () => {
    const root = makeRow({ entity_type: 'bibliography' });
    jest.spyOn(rowsMod, 'readCommentRows').mockResolvedValue([root]);
    const mentions = ['unique', 'shared'].map((entity) => ({
      entity,
      linkType: 'folio',
      uuid: entity,
      workUuid: 'w',
      toh: 'toh1',
      label: entity,
    }));
    jest
      .spyOn(mentionsMod, 'getCommentMentions')
      .mockResolvedValue(new Map([[root.uuid, mentions]]));
    const rows = [
      { work_uuid: 'w', folio_uuid: 'unique', toh: 'toh2' },
      { work_uuid: 'w', folio_uuid: 'shared', toh: 'toh2' },
      { work_uuid: 'other', folio_uuid: 'shared', toh: 'toh3' },
    ];
    const client = {
      from: (table: string) => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: { work_uuid: 'w' } }),
          }),
          in: async () =>
            table === 'works'
              ? { data: [{ uuid: 'w', toh: 'toh1' }] }
              : { data: rows, count: rows.length },
        }),
      }),
    } as unknown as DataClient;
    const res = await getCommentThreadDetail({ client, uuid: root.uuid });
    if (res.status !== 'found') throw new Error(res.status);
    expect(res.thread.mentions[0].annotationData?.linkToh).toBe('toh2');
    expect(res.thread.mentions[1].annotationData).toBeUndefined();
  });

  it('returns not-found for unknown Toh or invalid UUID', async () => {
    jest.spyOn(publicationsMod, 'resolveToh').mockResolvedValue([]);
    const client = {} as DataClient;

    await expect(
      resolveCommentWorks({ client, workUuid: 'not-a-uuid' }),
    ).resolves.toEqual({ status: 'not-found', query: 'not-a-uuid' });

    await expect(
      resolveCommentWorks({ client, toh: 'toh99999' }),
    ).resolves.toEqual({ status: 'not-found', query: 'toh99999' });
  });

  it('propagates DB error when host-work lookup fails in getCommentThreadDetail', async () => {
    const root = makeRow({ uuid: '11111111-1111-4111-8111-111111111111' });
    jest
      .spyOn(rowsMod, 'readCommentRows')
      .mockResolvedValueOnce([root])
      .mockResolvedValueOnce([root]);
    jest.spyOn(mentionsMod, 'getCommentMentions').mockResolvedValue(new Map());
    jest.spyOn(anchorsMod, 'getCommentAnchors').mockResolvedValue(new Map());

    const client = {
      from: jest.fn(() => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: null,
              error: { message: 'connection reset' },
            }),
          }),
        }),
      })),
    } as unknown as DataClient;

    const res = await getCommentThreadDetail({ client, uuid: root.uuid });
    expect(res).toEqual({
      status: 'error',
      error: expect.stringContaining('connection reset'),
    });
  });
});
