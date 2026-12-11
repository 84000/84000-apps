import type { CallToolResult } from '@modelcontextprotocol/sdk/types';
import type {
  CommentThreadDetail,
  DataClient,
} from '@eightyfourthousand/data-access';
import {
  checkPermission,
  getCommentByUuid,
  getCommentThreadDetail,
  getMentioningCommentDetails,
  getWorkCommentDetails,
  resolveComment,
  resolveCommentWorks,
} from '@eightyfourthousand/data-access';
import {
  createCommentReadTools,
  createCommentWriteTools,
  createGetCommentTool,
  createListCommentsMentioningTool,
  createListWorkCommentsTool,
  createResolveCommentTool,
} from './index';

jest.mock('@eightyfourthousand/data-access', () => ({
  ...jest.requireActual('@eightyfourthousand/data-access'),
  checkPermission: jest.fn(),
  resolveCommentWorks: jest.fn(),
  getWorkCommentDetails: jest.fn(),
  getMentioningCommentDetails: jest.fn(),
  getCommentThreadDetail: jest.fn(),
  getCommentByUuid: jest.fn(),
  resolveComment: jest.fn(),
}));

const mockedCheckPermission = jest.mocked(checkPermission);
const mockedResolveCommentWorks = jest.mocked(resolveCommentWorks);
const mockedGetWorkCommentDetails = jest.mocked(getWorkCommentDetails);
const mockedGetMentioningCommentDetails = jest.mocked(
  getMentioningCommentDetails,
);
const mockedGetCommentThreadDetail = jest.mocked(getCommentThreadDetail);
const mockedGetCommentByUuid = jest.mocked(getCommentByUuid);
const mockedResolveComment = jest.mocked(resolveComment);

const client = {} as DataClient;
const userId = '99999999-9999-4999-8999-999999999999';

const parseJson = (result: CallToolResult) => {
  const first = result.content[0];
  return JSON.parse(first && 'text' in first ? first.text : '');
};

const sampleThread: CommentThreadDetail = {
  uuid: 'c1e14a1b-7dac-4898-bfa8-580ebc920fc0',
  entityType: 'passage',
  entityUuid: 'c415cf83-ae7b-4048-849c-628c616734a2',
  tags: ['pending'],
  rootTags: ['pending'],
  resolved: false,
  resolvedAt: null,
  body: 'Toh 3887\ntext: "Reference Toh 3887"',
  mentions: [
    {
      uuid: 'm1',
      entity: 'b6552032-9074-40b2-a41b-8ef2ba62de50',
      linkType: 'work',
      workUuid: 'b6552032-9074-40b2-a41b-8ef2ba62de50',
      toh: 'toh3887',
      label: 'Toh 3887',
    },
  ],
  anchors: [
    {
      annotationUuid: '0d7473d4-e149-475f-8b6b-66b5e6390877',
      passageUuid: 'c415cf83-ae7b-4048-849c-628c616734a2',
      passageLabel: 'i.7',
      start: 464,
      end: 468,
      text: '3887',
    },
  ],
  replies: [],
  createdAt: '2026-12-10T00:00:00.000Z',
  work: {
    uuid: '61a1fa1f-a426-4fca-82e8-4cb061e07e29',
    toh: 'toh60',
    title: 'The Sutra',
  },
};

describe('MCP comment tools', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedCheckPermission.mockResolvedValue(true);
  });

  describe('tool descriptions (conversion guidance)', () => {
    it('tell an agent the tools, zero-length mention ops, order, dry-run, and editor confirmation steps', () => {
      const all = [
        ...createCommentReadTools(client),
        ...createCommentWriteTools(client, userId),
      ];
      expect(all.map((t) => t.name)).toEqual([
        'list-work-comments',
        'list-comments-mentioning',
        'get-comment',
        'resolve-comment',
      ]);

      for (const tool of all) {
        expect(tool.description).toContain('apply-work-edits');
        expect(tool.description).toContain('resolve-comment');
        expect(tool.description).toContain('delete-text');
        expect(tool.description).toContain('add-annotation');
        expect(tool.description).toContain('remove-annotation');
        expect(tool.description).toContain('omit `end`');
        expect(tool.description).toContain('matchedCommentUuids');
        expect(tool.description).toContain('get-comment');
        expect(tool.description).toContain('mention.annotationData');
        expect(tool.description).toContain('dryRun');
        expect(tool.description).toMatch(/show the editor/i);
      }
    });
  });

  describe('list-work-comments', () => {
    it('lists filtered threads for a work by toh', async () => {
      mockedResolveCommentWorks.mockResolvedValue({
        status: 'found',
        works: [{ uuid: 'w60', toh: 'toh60', title: 'Work 60' }],
      });
      mockedGetWorkCommentDetails.mockResolvedValue([sampleThread]);

      const tool = createListWorkCommentsTool(client);
      const res = await tool.handler(
        { toh: 'Toh 60', tag: 'pending', resolved: false } as never,
        {} as never,
      );

      expect(res.isError).toBeUndefined();
      expect(parseJson(res)).toMatchObject({
        work: { uuid: 'w60', toh: 'toh60', title: 'Work 60' },
        count: 1,
        comments: [sampleThread],
      });
    });

    it('returns an empty list for published source or caller without editor.read, and errors when permission check fails', async () => {
      const tool = createListWorkCommentsTool(client);

      const pub = await tool.handler(
        { toh: 'toh60', source: 'published' } as never,
        {} as never,
      );
      expect(pub.isError).toBeUndefined();
      expect(parseJson(pub)).toEqual({ count: 0, comments: [] });

      mockedCheckPermission.mockResolvedValueOnce(false);
      const unauth = await tool.handler({ toh: 'toh60' } as never, {} as never);
      expect(unauth.isError).toBeUndefined();
      expect(parseJson(unauth)).toEqual({ count: 0, comments: [] });
      expect(mockedGetWorkCommentDetails).not.toHaveBeenCalled();

      mockedCheckPermission.mockResolvedValueOnce(null);
      const failed = await tool.handler({ toh: 'toh60' } as never, {} as never);
      expect(failed.isError).toBe(true);
    });

    it('rejects missing or simultaneous workUuid and toh', async () => {
      const tool = createListWorkCommentsTool(client);
      const neither = await tool.handler({} as never, {} as never);
      expect(neither.isError).toBe(true);
      const both = await tool.handler(
        { workUuid: 'w1', toh: 'toh60' } as never,
        {} as never,
      );
      expect(both.isError).toBe(true);
    });

    it('returns an error naming an unknown Toh or UUID', async () => {
      mockedResolveCommentWorks.mockResolvedValue({
        status: 'not-found',
        query: 'toh99999',
      });
      const tool = createListWorkCommentsTool(client);
      const res = await tool.handler({ toh: 'toh99999' } as never, {} as never);

      expect(res.isError).toBe(true);
      expect(res.content[0]).toMatchObject({
        text: expect.stringContaining('toh99999'),
      });
    });
  });

  describe('list-comments-mentioning', () => {
    it('defaults to unresolved pending comments and allows overriding filters to null', async () => {
      mockedResolveCommentWorks.mockResolvedValue({
        status: 'found',
        works: [{ uuid: 'w3887', toh: 'toh3887', title: 'Madhyamakaloka' }],
      });
      mockedGetMentioningCommentDetails.mockResolvedValue([sampleThread]);

      const tool = createListCommentsMentioningTool(client);
      const res = await tool.handler({ toh: '3887' } as never, {} as never);

      expect(res.isError).toBeUndefined();
      expect(mockedGetMentioningCommentDetails).toHaveBeenCalledWith({
        client,
        workUuids: ['w3887'],
        tag: 'pending',
        resolved: false,
        source: 'draft',
      });
      expect(parseJson(res)).toMatchObject({
        target: { uuid: 'w3887', toh: 'toh3887', title: 'Madhyamakaloka' },
        count: 1,
        comments: [sampleThread],
      });

      await tool.handler(
        { toh: '3887', tag: null, resolved: null } as never,
        {} as never,
      );
      expect(mockedGetMentioningCommentDetails).toHaveBeenLastCalledWith({
        client,
        workUuids: ['w3887'],
        tag: undefined,
        resolved: undefined,
        source: 'draft',
      });
    });

    it('returns an empty list for published source or caller without editor.read', async () => {
      const tool = createListCommentsMentioningTool(client);
      mockedCheckPermission.mockResolvedValue(false);
      const res = await tool.handler({ toh: 'toh3887' } as never, {} as never);
      expect(res.isError).toBeUndefined();
      expect(parseJson(res)).toEqual({ count: 0, comments: [] });
    });
  });

  describe('get-comment', () => {
    it('returns the thread and errors on unknown UUID', async () => {
      mockedGetCommentThreadDetail.mockResolvedValueOnce({
        status: 'found',
        thread: sampleThread,
      });
      const tool = createGetCommentTool(client);
      const found = await tool.handler(
        { uuid: sampleThread.uuid } as never,
        {} as never,
      );
      expect(found.isError).toBeUndefined();
      expect(parseJson(found)).toEqual({ comment: sampleThread });

      mockedGetCommentThreadDetail.mockResolvedValueOnce({
        status: 'not-found',
      });
      const missing = await tool.handler(
        { uuid: '00000000-0000-4000-8000-000000000000' } as never,
        {} as never,
      );
      expect(missing.isError).toBe(true);
      expect(missing.content[0]).toMatchObject({
        text: expect.stringContaining('00000000-0000-4000-8000-000000000000'),
      });
    });

    it('returns null comment on published source or without editor.read', async () => {
      const tool = createGetCommentTool(client);
      const pub = await tool.handler(
        { uuid: sampleThread.uuid, source: 'published' } as never,
        {} as never,
      );
      expect(pub.isError).toBeUndefined();
      expect(parseJson(pub)).toEqual({ comment: null });
    });
  });

  describe('resolve-comment', () => {
    it('rejects callers without editor.edit without touching the database', async () => {
      mockedCheckPermission.mockResolvedValue(false);
      const tool = createResolveCommentTool(client, userId);
      const res = await tool.handler(
        { uuid: sampleThread.uuid } as never,
        {} as never,
      );

      expect(res.isError).toBe(true);
      expect(mockedGetCommentByUuid).not.toHaveBeenCalled();
      expect(mockedResolveComment).not.toHaveBeenCalled();
    });

    it('errors on reply UUID or unknown UUID', async () => {
      const tool = createResolveCommentTool(client, userId);
      mockedGetCommentByUuid.mockResolvedValueOnce({ status: 'not-found' });
      const missing = await tool.handler(
        { uuid: '00000000-0000-4000-8000-000000000000' } as never,
        {} as never,
      );
      expect(missing.isError).toBe(true);
      expect(missing.content[0]).toMatchObject({
        text: expect.stringContaining('00000000-0000-4000-8000-000000000000'),
      });

      mockedGetCommentByUuid.mockResolvedValueOnce({
        status: 'found',
        comment: {
          uuid: '22222222-2222-4222-8222-222222222222',
          parentUuid: sampleThread.uuid,
          entityUuid: sampleThread.entityUuid,
          entityType: 'passage',
          content: '<p>Reply</p>',
          userUuid: userId,
          createdAt: '2026-12-10T00:00:00.000Z',
          updatedAt: '2026-12-10T00:00:00.000Z',
          tags: [],
        },
      });
      const reply = await tool.handler(
        { uuid: '22222222-2222-4222-8222-222222222222' } as never,
        {} as never,
      );
      expect(reply.isError).toBe(true);
      expect(mockedResolveComment).not.toHaveBeenCalled();
    });

    it('supports dryRun without mutating', async () => {
      mockedGetCommentByUuid.mockResolvedValue({
        status: 'found',
        comment: {
          uuid: sampleThread.uuid,
          entityUuid: sampleThread.entityUuid,
          entityType: 'passage',
          content: '<p>Toh 3887</p>',
          userUuid: userId,
          createdAt: '2026-12-10T00:00:00.000Z',
          updatedAt: '2026-12-10T00:00:00.000Z',
          tags: ['pending'],
        },
      });
      const tool = createResolveCommentTool(client, userId);
      const res = await tool.handler(
        { uuid: sampleThread.uuid, dryRun: true } as never,
        {} as never,
      );

      expect(res.isError).toBeUndefined();
      expect(parseJson(res)).toMatchObject({
        success: true,
        dryRun: true,
        applied: false,
        alreadyResolved: false,
        comment: {
          uuid: sampleThread.uuid,
          body: 'Toh 3887',
          wouldResolve: true,
        },
      });
      expect(mockedResolveComment).not.toHaveBeenCalled();
    });

    it('reports already-resolved threads without updating', async () => {
      mockedGetCommentByUuid.mockResolvedValue({
        status: 'found',
        comment: {
          uuid: sampleThread.uuid,
          entityUuid: sampleThread.entityUuid,
          entityType: 'passage',
          content: '<p>Toh 3887</p>',
          userUuid: userId,
          createdAt: '2026-12-10T00:00:00.000Z',
          updatedAt: '2026-12-10T00:00:00.000Z',
          resolvedAt: '2026-12-10T05:00:00.000Z',
          resolvedBy: userId,
          tags: ['pending'],
        },
      });
      const tool = createResolveCommentTool(client, userId);
      const res = await tool.handler(
        { uuid: sampleThread.uuid } as never,
        {} as never,
      );

      expect(res.isError).toBeUndefined();
      expect(parseJson(res)).toMatchObject({
        success: true,
        applied: false,
        alreadyResolved: true,
      });
      expect(mockedResolveComment).not.toHaveBeenCalled();
    });

    it('reports a concurrent resolution as a no-op with the original attribution', async () => {
      const comment = {
        uuid: sampleThread.uuid,
        entityUuid: sampleThread.entityUuid,
        entityType: sampleThread.entityType,
        tags: ['pending'],
        content: '<p>Check this link</p>',
        userUuid: userId,
        createdAt: sampleThread.createdAt,
        updatedAt: sampleThread.createdAt,
      };
      mockedGetCommentByUuid.mockResolvedValueOnce({
        status: 'found',
        comment,
      });
      const winner = {
        resolvedAt: '2026-12-11T00:00:00Z',
        resolvedBy: 'another-editor',
      };
      mockedResolveComment.mockResolvedValueOnce({
        success: true,
        alreadyResolved: true,
        comment: { ...comment, ...winner },
      });
      const res = await createResolveCommentTool(client, userId).handler(
        { uuid: comment.uuid } as never,
        {} as never,
      );
      expect(parseJson(res)).toMatchObject({
        applied: false,
        alreadyResolved: true,
        comment: winner,
      });
    });

    it('resolves an open thread root', async () => {
      mockedGetCommentByUuid.mockResolvedValue({
        status: 'found',
        comment: {
          uuid: sampleThread.uuid,
          entityUuid: sampleThread.entityUuid,
          entityType: 'passage',
          content: '<p>Toh 3887</p>',
          userUuid: userId,
          createdAt: '2026-12-10T00:00:00.000Z',
          updatedAt: '2026-12-10T00:00:00.000Z',
          tags: ['pending'],
        },
      });
      mockedResolveComment.mockResolvedValue({
        success: true,
        comment: {
          uuid: sampleThread.uuid,
          entityUuid: sampleThread.entityUuid,
          entityType: 'passage',
          content: '<p>Toh 3887</p>',
          userUuid: userId,
          createdAt: '2026-12-10T00:00:00.000Z',
          updatedAt: '2026-12-10T00:00:00.000Z',
          resolvedAt: '2026-12-11T00:00:00.000Z',
          resolvedBy: userId,
          tags: ['pending'],
        },
      });

      const tool = createResolveCommentTool(client, userId);
      const res = await tool.handler(
        { uuid: sampleThread.uuid } as never,
        {} as never,
      );

      expect(res.isError).toBeUndefined();
      expect(mockedResolveComment).toHaveBeenCalledWith({
        client,
        uuid: sampleThread.uuid,
        resolved: true,
        userUuid: userId,
      });
      expect(parseJson(res)).toMatchObject({
        success: true,
        applied: true,
        alreadyResolved: false,
        comment: {
          uuid: sampleThread.uuid,
          resolved: true,
          resolvedAt: '2026-12-11T00:00:00.000Z',
        },
      });
    });
  });
});
