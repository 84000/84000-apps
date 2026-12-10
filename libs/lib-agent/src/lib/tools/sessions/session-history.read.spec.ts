/**
 * Acceptance: what `read-session-documents` returns for `history: true`
 * and for `archivePaths`. Real data-access storage code over an in-memory
 * storage client; only the database-backed helpers are stubbed.
 */
import { hasPermission, resolveToh } from '@eightyfourthousand/data-access';
import { createWriteSessionDocumentsTool } from './write-session-documents';
import { createReadSessionDocumentsTool } from './read-session-documents';
import {
  FAKE_DATE_ONLY,
  FakeStorage,
  createHarness,
  jsonOf,
  textOf,
  type HistoryEntry,
  type HistoryResult,
} from './session-history.fake-storage';

jest.mock('@eightyfourthousand/data-access', () => ({
  ...jest.requireActual('@eightyfourthousand/data-access'),
  hasPermission: jest.fn(),
  resolveToh: jest.fn(),
}));

const T0 = new Date('2026-12-01T10:00:00.000Z');
const HOUR = 3_600_000;
const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';
const DOCX =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

describe('read-session-documents: history', () => {
  let storage: FakeStorage;
  let readTool: ReturnType<typeof createReadSessionDocumentsTool>;
  let a: ReturnType<typeof createHarness>;
  let b: ReturnType<typeof createHarness>;

  const at = (hours: number) => jest.setSystemTime(T0.getTime() + hours * HOUR);

  beforeEach(() => {
    jest.useFakeTimers({ now: T0, doNotFake: [...FAKE_DATE_ONLY] });
    jest.mocked(hasPermission).mockResolvedValue(true);
    jest
      .mocked(resolveToh)
      .mockResolvedValue([{ workUuid: 'work-uuid' }] as unknown as Awaited<
        ReturnType<typeof resolveToh>
      >);
    storage = new FakeStorage();
    readTool = createReadSessionDocumentsTool(storage.client);
    const make = (user: string) =>
      createHarness({
        storage,
        readTool,
        writeTool: createWriteSessionDocumentsTool(storage.client, user),
      });
    a = make(USER_A);
    b = make(USER_B);
  });

  afterEach(() => jest.useRealTimers());

  /** Four saves, two stages, two users, hours apart. Returns each save's uploads. */
  const seed = async () => {
    at(0);
    const first = await a.save(
      {
        files: [
          { filename: 'toh345_stage1.docx', role: 'primary' },
          { filename: 'toh345_stage1.md', role: 'supporting' },
        ],
        model: { name: 'claude-opus', version: '4.7' },
        summary: 'first draft',
      },
      {
        contents: {
          'toh345_stage1.docx': 'docx v1',
          'toh345_stage1.md': 'md v1',
        },
      },
    );
    at(1);
    const review = await b.save(
      {
        stage: 'stage2',
        files: [{ filename: 'toh345_stage2.md', role: 'primary' }],
        model: { name: 'claude-sonnet' },
        summary: 'review',
      },
      { contents: { 'toh345_stage2.md': 'review v1' } },
    );
    at(2);
    const second = await a.save(
      {
        files: [{ filename: 'toh345_stage1.md', role: 'supporting' }],
        summary: 'second pass',
      },
      { contents: { 'toh345_stage1.md': 'md v2' } },
    );
    at(3);
    const third = await a.save(
      {
        files: [
          { filename: 'toh345_stage1.docx', role: 'primary' },
          { filename: 'toh345_stage1.md', role: 'supporting' },
        ],
        model: { name: 'claude-opus', version: '4.7' },
        summary: 'third',
      },
      {
        contents: {
          'toh345_stage1.docx': 'docx v2',
          'toh345_stage1.md': 'md v3',
        },
      },
    );
    return { first, review, second, third };
  };

  const historyOf = async (args: Record<string, unknown> = {}) => {
    const result = await a.history(args);
    expect({
      isError: result.isError,
      text: textOf(result).slice(0, 200),
    }).toEqual({
      isError: undefined,
      text: expect.stringContaining('entries'),
    });
    return jsonOf<HistoryResult>(result);
  };

  const entry = (entries: HistoryEntry[], summary: string) =>
    entries.find((e) => e.summary === summary) as HistoryEntry;

  it('one entry per save across every stage, newest first', async () => {
    await seed();
    const history = await historyOf();

    expect(history.toh).toBe('toh345');
    expect(history.entries.map((e) => e.summary)).toEqual([
      'third',
      'second pass',
      'review',
      'first draft',
    ]);
    expect(history.entries.map((e) => e.timestamp)).toEqual([
      new Date(T0.getTime() + 3 * HOUR).toISOString(),
      new Date(T0.getTime() + 2 * HOUR).toISOString(),
      new Date(T0.getTime() + 1 * HOUR).toISOString(),
      T0.toISOString(),
    ]);
    expect(history.entries.map((e) => e.stage)).toEqual([
      'stage1',
      'stage1',
      'stage2',
      'stage1',
    ]);
  });

  it('adding a stage limits the entries to that stage', async () => {
    await seed();

    const one = await historyOf({ stage: 'stage1' });
    expect(one.stage).toBe('stage1');
    expect(one.entries.map((e) => e.summary)).toEqual([
      'third',
      'second pass',
      'first draft',
    ]);

    const two = await historyOf({ stage: 'stage2' });
    expect(two.entries.map((e) => e.summary)).toEqual(['review']);
  });

  it('each entry has time, user, model, stage, summary and the files named in that save with roles', async () => {
    await seed();
    const { entries } = await historyOf();

    const first = entry(entries, 'first draft');
    expect(first.timestamp).toBe(T0.toISOString());
    expect(first.userUuid).toBe(USER_A);
    expect(first.model).toEqual({ name: 'claude-opus', version: '4.7' });
    expect(first.stage).toBe('stage1');
    expect(first.files).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          filename: 'toh345_stage1.docx',
          contentType: DOCX,
          role: 'primary',
        }),
        expect.objectContaining({
          filename: 'toh345_stage1.md',
          contentType: 'text/markdown',
          role: 'supporting',
        }),
      ]),
    );
    expect(first.files).toHaveLength(2);

    const review = entry(entries, 'review');
    expect(review.userUuid).toBe(USER_B);
    expect(review.model?.name).toBe('claude-sonnet');
    expect(review.model?.version).toBeUndefined();
    expect(review.files).toEqual([
      expect.objectContaining({
        filename: 'toh345_stage2.md',
        role: 'primary',
      }),
    ]);

    // A save that named no model records none.
    expect(entry(entries, 'second pass').model).toBeUndefined();
  });

  it('a later save lists only the files it named, not ones carried in the manifest', async () => {
    await seed();
    const second = entry((await historyOf()).entries, 'second pass');
    expect(second.files.map((f) => f.filename)).toEqual(['toh345_stage1.md']);
  });

  it('each replaced file points at the archived earlier version, which reads back', async () => {
    const { first, second, third } = await seed();
    const { entries } = await historyOf();
    const byName = (e: HistoryEntry, name: string) =>
      e.files.find((f) => f.filename === name);

    // A file's first save replaced nothing.
    for (const f of entry(entries, 'first draft').files) {
      expect('previousVersionPath' in f).toBe(false);
    }
    expect(
      'previousVersionPath' in (entry(entries, 'review').files[0] ?? {}),
    ).toBe(false);

    const md2 = byName(entry(entries, 'second pass'), 'toh345_stage1.md');
    expect(md2?.previousVersionPath).toBe(second.uploads[0].archivedPath);

    const t = entry(entries, 'third');
    const docx3 = byName(t, 'toh345_stage1.docx')?.previousVersionPath;
    const md3 = byName(t, 'toh345_stage1.md')?.previousVersionPath;
    expect(docx3).toBe(
      third.uploads.find((u) => u.filename === 'toh345_stage1.docx')
        ?.archivedPath,
    );
    expect(md3).toBe(
      third.uploads.find((u) => u.filename === 'toh345_stage1.md')
        ?.archivedPath,
    );
    expect(first.uploads.every((u) => !u.archivedPath)).toBe(true);

    // .md comes back inline, as the version that was replaced.
    const mdRead = jsonOf(
      await b.read({ archivePaths: [md2?.previousVersionPath] }),
    );
    expect(mdRead.toh).toBe('toh345');
    expect(mdRead.documents).toHaveLength(1);
    expect(mdRead.documents[0].content).toBe('md v1');

    const md3Read = jsonOf(await b.read({ archivePaths: [md3] }));
    expect(md3Read.documents[0].content).toBe('md v2');

    // .docx comes back as a download URL, not as text.
    const docxRead = jsonOf(await b.read({ archivePaths: [docx3] }));
    expect(docxRead.documents).toHaveLength(1);
    expect(typeof docxRead.documents[0].downloadUrl).toBe('string');
    expect(docxRead.documents[0].downloadUrl).toContain(docx3);
    expect('content' in docxRead.documents[0]).toBe(false);
  });

  it('an archived .json comes back inline, and several paths read in one call', async () => {
    at(0);
    await a.save(
      { stage: 'stage0', files: [{ filename: 'toh345_stage0.json' }] },
      { contents: { 'toh345_stage0.json': '{"v":1}' } },
    );
    at(1);
    await a.save(
      {
        stage: 'stage0',
        files: [{ filename: 'toh345_stage0.json' }, { filename: 'extra.md' }],
      },
      { contents: { 'toh345_stage0.json': '{"v":2}', 'extra.md': 'x1' } },
    );
    at(2);
    await a.save(
      { stage: 'stage0', files: [{ filename: 'extra.md' }] },
      { contents: { 'extra.md': 'x2' } },
    );

    const { entries } = await historyOf({ stage: 'stage0' });
    const paths = entries.flatMap((e) =>
      e.files.flatMap((f) =>
        f.previousVersionPath ? [f.previousVersionPath] : [],
      ),
    );
    expect(paths).toHaveLength(2);

    const read = jsonOf(await a.read({ archivePaths: paths }));
    expect(
      read.documents.map((d: { content: string }) => d.content).sort(),
    ).toEqual(['x1', '{"v":1}']);
  });

  it('a markdown rendering with one section per save, newest first, beside the structured entries', async () => {
    await seed();
    const { entries, markdown } = await historyOf();

    expect(entries).toHaveLength(4);
    expect(typeof markdown).toBe('string');
    expect(markdown.match(/^#{1,6}\s/gm)?.length ?? 0).toBeGreaterThanOrEqual(
      4,
    );

    const positions = ['third', 'second pass', 'review', 'first draft'].map(
      (summary) => markdown.indexOf(summary),
    );
    expect(positions.every((p) => p >= 0)).toBe(true);
    expect([...positions].sort((x, y) => x - y)).toEqual(positions);

    for (const e of entries) {
      expect(markdown).toContain(e.userUuid);
      for (const f of e.files) expect(markdown).toContain(f.filename);
    }
    const second = entry(entries, 'second pass');
    expect(markdown).toContain(second.files[0].previousVersionPath);
  });

  it.each([
    ['harness.read only', (p: string) => p === 'harness.read', true],
    ['harness.edit only', (p: string) => p === 'harness.edit', false],
  ])('reading the history needs harness.read (%s)', async (_n, grant, ok) => {
    await seed();
    jest
      .mocked(hasPermission)
      .mockImplementation(async ({ permission }) => grant(permission));
    storage.listCalls = 0;

    if (ok) {
      expect((await historyOf()).entries).toHaveLength(4);
      return;
    }
    const result = await a.history();
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('harness.read');
    expect(storage.listCalls).toBe(0);
    expect(textOf(result)).not.toContain('first draft');

    // Archived versions are read-gated the same way.
    const archived = storage.paths('archive/')[0];
    const denied = await a.read({ archivePaths: [archived] });
    expect(denied.isError).toBe(true);
    expect(textOf(denied)).toContain('harness.read');
  });
});
