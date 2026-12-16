import { createReadSessionDocumentsTool } from './read-session-documents';
import type { DataClient } from '@eightyfourthousand/data-access';
import {
  hasPermission,
  listSessionDocuments,
  readSessionDocuments,
  readSessionHistory,
  readSessionNotes,
} from '@eightyfourthousand/data-access';

jest.mock('@eightyfourthousand/data-access', () => ({
  SESSION_STAGES: ['stage0', 'stage1'],
  SESSION_NOTES_FOLDER: 'sessions',
  SESSION_RECORDS_NAME: 'records',
  SESSION_VERDICTS: [
    'usable as is',
    'usable with changes',
    'not usable',
    'no answer',
  ],
  VERDICT_SOURCES: ['asked', 'volunteered'],
  VERDICT_WORDS_LIMIT: 500,
  hasPermission: jest.fn(),
  listSessionDocuments: jest.fn(),
  readSessionDocuments: jest.fn(),
  readSessionHistory: jest.fn(),
  readSessionNotes: jest.fn(),
  invalidArchivePaths: ({ toh, paths }: { toh: string; paths: string[] }) =>
    paths.filter((p) => !p.startsWith(`archive/${toh}/`) || p.includes('..')),
  invalidSessionFilenames: (filenames: string[]) =>
    filenames.filter((n) => !n || n.includes('/') || n === '..'),
  sessionToh: (input: string) =>
    /^toh\d+/.test(input.trim().toLowerCase())
      ? input.trim().toLowerCase()
      : undefined,
  sessionPath: ({
    toh,
    stage,
    filename,
  }: {
    toh: string;
    stage: string;
    filename: string;
  }) => `${toh}/${stage}/${filename}`,
}));

const mockedHasPermission = jest.mocked(hasPermission);
const mockedList = jest.mocked(listSessionDocuments);
const mockedRead = jest.mocked(readSessionDocuments);
const mockedHistory = jest.mocked(readSessionHistory);
const mockedNotes = jest.mocked(readSessionNotes);

describe('read-session-documents tool', () => {
  const client = {} as DataClient;
  const tool = createReadSessionDocumentsTool(client);
  const extra = {} as Parameters<typeof tool.handler>[1];

  const call = (args: Record<string, unknown>) =>
    tool.handler(args as never, extra);

  const text = (result: Awaited<ReturnType<typeof call>>) =>
    (result.content[0] as { text: string }).text;

  beforeEach(() => {
    jest.clearAllMocks();
    mockedHasPermission.mockResolvedValue(true);
  });

  it('refuses without harness.read', async () => {
    mockedHasPermission.mockResolvedValue(false);

    const result = await call({ toh: 'toh345' });

    expect(result.isError).toBe(true);
    expect(mockedList).not.toHaveBeenCalled();
  });

  it('lists the tree when no names are given', async () => {
    mockedList.mockResolvedValue(['toh345/stage0/toh345_stage0.md']);

    const result = await call({ toh: 'toh345' });

    expect(JSON.parse(text(result))).toEqual({
      toh: 'toh345',
      documents: ['toh345/stage0/toh345_stage0.md'],
    });
  });

  it('leaves the session notes out of a read that names no stage', async () => {
    mockedList.mockResolvedValue([]);

    await call({ toh: 'toh345' });

    expect(mockedNotes).not.toHaveBeenCalled();
  });

  it('reports a failed listing rather than an empty work', async () => {
    mockedList.mockResolvedValue(undefined);

    const result = await call({ toh: 'toh345' });

    expect(result.isError).toBe(true);
  });

  it('resolves names within a stage', async () => {
    const document = {
      path: 'toh345/stage0/toh345_stage0.md',
      filename: 'toh345_stage0.md',
      contentType: 'text/markdown',
      content: '# Stage 0',
    };
    mockedRead.mockResolvedValue({
      documents: [document],
      missing: [],
      failed: [],
    });

    const result = await call({
      toh: 'toh345',
      stage: 'stage0',
      names: ['toh345_stage0.md'],
    });

    expect(mockedRead).toHaveBeenCalledWith({
      client,
      paths: ['toh345/stage0/toh345_stage0.md'],
    });
    expect(JSON.parse(text(result))).toEqual({
      toh: 'toh345',
      stage: 'stage0',
      documents: [document],
    });
  });

  it('asks for a stage rather than guessing which one a name is in', async () => {
    const result = await call({ toh: 'toh345', names: ['toh345_stage0.md'] });

    expect(result.isError).toBe(true);
    expect(mockedRead).not.toHaveBeenCalled();
  });

  it('reports an unreadable document as an error, never as unsaved', async () => {
    mockedRead.mockResolvedValue({
      documents: [],
      missing: [],
      failed: [
        {
          path: 'toh345/stage0/toh345_stage0.md',
          error: 'network unreachable',
        },
      ],
    });

    const result = await call({
      toh: 'toh345',
      stage: 'stage0',
      names: ['toh345_stage0.md'],
    });

    expect(result.isError).toBe(true);
    expect(text(result)).toContain('do not treat them as unsaved');
  });

  it('refuses a work name that is not a Tohoku number', async () => {
    const result = await call({ toh: 'archive' });

    expect(result.isError).toBe(true);
    expect(mockedList).not.toHaveBeenCalled();
  });

  it('rejects a name that is a path', async () => {
    const result = await call({
      toh: 'toh345',
      stage: 'stage0',
      names: ['../archive/x.md'],
    });

    expect(result.isError).toBe(true);
    expect(mockedRead).not.toHaveBeenCalled();
  });

  describe('history', () => {
    const entry = {
      timestamp: '2026-12-10T12:00:00.000Z',
      stage: 'stage1' as const,
      userUuid: 'user-uuid',
      model: { name: 'claude-opus', version: '5' },
      summary: 'Re-drafted F.12a after a Stage 2 finding.\n## Fake heading',
      files: [
        {
          filename: 'toh345_stage1.md',
          contentType: 'text/markdown',
          role: 'primary' as const,
          previousVersionPath:
            'archive/toh345/stage1/toh345_stage1.md/20261210T120000Z.md',
        },
      ],
    };

    it('returns the entries and a markdown rendering of them', async () => {
      mockedHistory.mockResolvedValue({ entries: [entry] });

      const result = await call({ toh: 'toh345', history: true });
      const body = JSON.parse(text(result));

      expect(mockedHistory).toHaveBeenCalledWith({
        client,
        toh: 'toh345',
        stage: undefined,
      });
      expect(body.entries).toEqual([entry]);
      expect(body.markdown).toContain('## 2026-12-10T12:00:00.000Z · stage1');
      expect(body.markdown).toContain('claude-opus (5)');
      expect(body.markdown).toContain(entry.files[0].previousVersionPath);
      expect(body.markdown).toContain('recorded when the save was authorized');
      // An agent's summary cannot open a section of its own.
      expect(body.markdown).not.toContain('\n## Fake heading');
    });

    it('reports an unreadable history as an error, never as empty', async () => {
      mockedHistory.mockResolvedValue({ error: 'listing failed' });

      const result = await call({ toh: 'toh345', history: true });

      expect(result.isError).toBe(true);
      expect(text(result)).toContain('do not treat it as empty');
    });

    it('needs harness.read', async () => {
      mockedHasPermission.mockResolvedValue(false);

      const result = await call({ toh: 'toh345', history: true });

      expect(result.isError).toBe(true);
      expect(mockedHistory).not.toHaveBeenCalled();
    });
  });

  it('reads an earlier version by its archive path, without a stage', async () => {
    const path = 'archive/toh345/stage1/toh345_stage1.md/20261210T120000Z.md';
    mockedRead.mockResolvedValue({
      documents: [
        {
          path,
          filename: '20261210T120000Z.md',
          contentType: 'text/markdown',
          content: 'earlier',
        },
      ],
      missing: [],
      failed: [],
    });

    const result = await call({ toh: 'toh345', archivePaths: [path] });

    expect(result.isError).toBeFalsy();
    expect(mockedRead).toHaveBeenCalledWith({ client, paths: [path] });
  });

  it('refuses an archive path outside the work', async () => {
    const result = await call({
      toh: 'toh345',
      archivePaths: ['archive/toh346/stage1/x.md/20261210T120000Z.md'],
    });

    expect(result.isError).toBe(true);
    expect(mockedRead).not.toHaveBeenCalled();
  });
});
