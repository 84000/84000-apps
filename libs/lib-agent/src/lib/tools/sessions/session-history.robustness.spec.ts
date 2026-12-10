/**
 * Acceptance: saves made before this shipped, saves a second apart,
 * empty and unreadable histories, and a history longer than one storage page.
 * Real data-access storage code over an in-memory storage client; only the
 * database-backed helpers are stubbed.
 */
import { hasPermission, resolveToh } from '@eightyfourthousand/data-access';
import { createWriteSessionDocumentsTool } from './write-session-documents';
import { createReadSessionDocumentsTool } from './read-session-documents';
import {
  FAKE_DATE_ONLY,
  FakeStorage,
  NO_SUMMARY,
  archiveKey,
  createHarness,
  jsonOf,
  manifestJson,
  textOf,
  type HistoryResult,
} from './session-history.fake-storage';

jest.mock('@eightyfourthousand/data-access', () => ({
  ...jest.requireActual('@eightyfourthousand/data-access'),
  hasPermission: jest.fn(),
  resolveToh: jest.fn(),
}));

const T0 = new Date('2026-12-01T10:00:00.000Z');
const USER = '11111111-1111-4111-8111-111111111111';
const LEGACY_1 = '33333333-3333-4333-8333-333333333333';
const LEGACY_2 = '44444444-4444-4444-8444-444444444444';

describe('session history: robustness', () => {
  let storage: FakeStorage;
  let h: ReturnType<typeof createHarness>;

  beforeEach(() => {
    jest.useFakeTimers({ now: T0, doNotFake: [...FAKE_DATE_ONLY] });
    jest.mocked(hasPermission).mockResolvedValue(true);
    jest
      .mocked(resolveToh)
      .mockResolvedValue([{ workUuid: 'work-uuid' }] as unknown as Awaited<
        ReturnType<typeof resolveToh>
      >);
    storage = new FakeStorage();
    h = createHarness({
      storage,
      readTool: createReadSessionDocumentsTool(storage.client),
      writeTool: createWriteSessionDocumentsTool(storage.client, USER),
    });
  });

  afterEach(() => jest.useRealTimers());

  const historyOf = async (args: Record<string, unknown> = {}) => {
    const result = await h.history(args);
    expect({
      isError: result.isError,
      text: textOf(result).slice(0, 200),
    }).toEqual({
      isError: undefined,
      text: expect.stringContaining('entries'),
    });
    return jsonOf<HistoryResult>(result);
  };

  const md = (filename: string, role = 'primary') => ({
    filename,
    contentType: 'text/markdown',
    role,
  });

  /** A work saved before summaries existed: manifests with no `summary`. */
  const seedLegacy = () => {
    const save1 = new Date('2026-11-20T09:00:00.000Z');
    const save2 = new Date('2026-11-25T12:00:00.000Z');
    storage.put(
      archiveKey('toh345/stage1/manifest.json', save2, '.json'),
      manifestJson({
        toh: 'toh345',
        stage: 'stage1',
        timestamp: save1.toISOString(),
        userUuid: LEGACY_1,
        files: [md('toh345_stage1.md')],
        model: { name: 'claude-opus' },
        workUuid: 'work-uuid',
      }),
    );
    storage.put(
      archiveKey('toh345/stage1/toh345_stage1.md', save2, '.md'),
      'md from save 1',
    );
    storage.put(
      'toh345/stage1/manifest.json',
      manifestJson({
        toh: 'toh345',
        stage: 'stage1',
        timestamp: save2.toISOString(),
        userUuid: LEGACY_2,
        files: [md('toh345_stage1.md')],
        model: { name: 'claude-opus', version: '4.5' },
        workUuid: 'work-uuid',
      }),
    );
    storage.put('toh345/stage1/toh345_stage1.md', 'md from save 2');
    storage.put(
      'toh345/stage2/manifest.json',
      manifestJson({
        toh: 'toh345',
        stage: 'stage2',
        timestamp: '2026-11-26T08:00:00.000Z',
        userUuid: LEGACY_1,
        files: [md('toh345_stage2.md')],
      }),
    );
    storage.put('toh345/stage2/toh345_stage2.md', 'review');
  };

  it('saves made before this shipped still appear, with "No summary recorded" and their manifest provenance', async () => {
    seedLegacy();
    const { entries } = await historyOf();

    expect(entries.map((e) => e.userUuid)).toEqual([
      LEGACY_1, // stage2, 26 Nov
      LEGACY_2, // stage1, 25 Nov (the live manifest)
      LEGACY_1, // stage1, 20 Nov (archived manifest)
    ]);
    expect(entries.map((e) => new Date(e.timestamp).getTime())).toEqual([
      Date.parse('2026-11-26T08:00:00.000Z'),
      Date.parse('2026-11-25T12:00:00.000Z'),
      Date.parse('2026-11-20T09:00:00.000Z'),
    ]);
    expect(entries.map((e) => e.stage)).toEqual(['stage2', 'stage1', 'stage1']);
    expect(entries.every((e) => e.summary === NO_SUMMARY)).toBe(true);
    expect(entries[0].model).toBeUndefined();
    expect(entries[1].model).toEqual({ name: 'claude-opus', version: '4.5' });
    expect(entries[2].model?.name).toBe('claude-opus');
    expect(entries[2].files.map((f) => f.filename)).toContain(
      'toh345_stage1.md',
    );
  });

  it('a new save lands on top of old ones without disturbing them', async () => {
    seedLegacy();
    const before = (await historyOf()).entries;

    jest.setSystemTime(T0);
    await h.save({
      files: [{ filename: 'toh345_stage1.md', role: 'primary' }],
      summary: 'after the change',
    });

    const after = (await historyOf()).entries;
    expect(after).toHaveLength(4);
    expect(after[0].summary).toBe('after the change');
    expect(after[0].userUuid).toBe(USER);
    expect(after.slice(1)).toEqual(before);
  });

  it('two saves to one work and stage a second apart give two entries, neither changed by the other', async () => {
    const files = [{ filename: 'toh345_stage1.md', role: 'primary' as const }];
    await h.save({ files, summary: 'one' });
    const [onlyOne] = (await historyOf()).entries;
    const archiveBefore = storage.snapshotArchive();

    jest.setSystemTime(T0.getTime() + 1000);
    await h.save({ files, summary: 'two' });
    jest.setSystemTime(T0.getTime() + 2000);
    await h.save({ files, summary: 'three' });

    const { entries } = await historyOf();
    expect(entries.map((e) => e.summary)).toEqual(['three', 'two', 'one']);
    expect(entries.map((e) => e.timestamp)).toEqual([
      new Date(T0.getTime() + 2000).toISOString(),
      new Date(T0.getTime() + 1000).toISOString(),
      T0.toISOString(),
    ]);
    // Entry one is exactly what it was before the later saves.
    expect(entries[2]).toEqual(onlyOne);

    // The archive only grows: nothing under it was updated or deleted.
    expect(storage.archiveViolations).toEqual([]);
    const now = storage.snapshotArchive();
    for (const [path, content] of JSON.parse(archiveBefore)) {
      expect(JSON.parse(now)).toContainEqual([path, content]);
    }
  });

  it('reading a history writes nothing', async () => {
    seedLegacy();
    await h.save({ files: [{ filename: 'toh345_stage1.md' }], summary: 'x' });
    const before = JSON.stringify(
      storage.paths().map((p) => [p, storage.get(p)]),
    );
    await historyOf();
    await historyOf({ stage: 'stage1' });
    expect(
      JSON.stringify(storage.paths().map((p) => [p, storage.get(p)])),
    ).toBe(before);
    expect(storage.archiveViolations).toEqual([]);
  });

  it('a work with no saves has an empty history, not an error', async () => {
    const empty = await historyOf();
    expect(empty.entries).toEqual([]);
    expect(typeof empty.markdown).toBe('string');

    // Another work's saves, and another stage's, are not this history.
    await h.save({
      toh: 'toh346',
      files: [{ filename: 'toh346_stage1.md' }],
      summary: 'other work',
    });
    await h.save({
      stage: 'stage2',
      files: [{ filename: 'toh345_stage2.md' }],
      summary: 'other stage',
    });
    expect((await historyOf({ stage: 'stage1' })).entries).toEqual([]);
    expect((await historyOf({ toh: 'toh347' })).entries).toEqual([]);
  });

  describe('a history that cannot be read is an error, not an empty or shortened one', () => {
    const cases: [string, (s: FakeStorage) => void][] = [
      ['listing fails everywhere', (s) => (s.failList = () => true)],
      [
        'listing the archive fails',
        (s) => (s.failList = (prefix) => prefix.startsWith('archive')),
      ],
      [
        'an archived manifest cannot be downloaded',
        (s) =>
          (s.failDownload = (p) =>
            p.startsWith('archive/') && p.includes('manifest.json')),
      ],
      [
        'the live manifest cannot be downloaded',
        (s) => (s.failDownload = (p) => p === 'toh345/stage1/manifest.json'),
      ],
    ];

    it.each(cases)('%s', async (_name, break_) => {
      const files = [
        { filename: 'toh345_stage1.md', role: 'primary' as const },
      ];
      await h.save({ files, summary: 'one' });
      jest.setSystemTime(T0.getTime() + 5000);
      await h.save({ files, summary: 'two' });
      expect((await historyOf()).entries).toHaveLength(2);

      break_(storage);
      const result = await h.history();
      expect(result.isError).toBe(true);
    });
  });

  it('a stage with more saves than one storage listing returns is not silently shortened', async () => {
    const SAVES = 1100; // one more than the 1000-entry listing cap
    const base = Date.parse('2026-06-01T00:00:00.000Z');
    const manifest = (i: number) =>
      manifestJson({
        toh: 'toh345',
        stage: 'stage1',
        timestamp: new Date(base + i * 1000).toISOString(),
        userUuid: USER,
        files: [md('toh345_stage1.md')],
        summary: `save ${i}`,
      });
    for (let i = 0; i < SAVES - 1; i++) {
      storage.put(
        archiveKey(
          'toh345/stage1/manifest.json',
          new Date(base + (i + 1) * 1000),
          '.json',
        ),
        manifest(i),
      );
    }
    storage.put('toh345/stage1/manifest.json', manifest(SAVES - 1));
    storage.put('toh345/stage1/toh345_stage1.md', 'live');

    const result = await h.history({ stage: 'stage1' });
    if (result.isError) return; // refusing is a loud answer, not a short one

    const json = jsonOf<HistoryResult & Record<string, unknown>>(result);
    expect(Array.isArray(json.entries)).toBe(true);
    if (json.entries.length === SAVES) {
      expect(json.entries[0].summary).toBe(`save ${SAVES - 1}`);
      expect(json.entries[SAVES - 1].summary).toBe('save 0');
      return;
    }
    // Otherwise the shortfall must be reported, not left for the reader to guess.
    const flagged = Object.entries(json).filter(
      ([key, value]) => /truncat|partial|incomplete/i.test(key) && !!value,
    );
    expect({ entries: json.entries.length, flagged }).toEqual({
      entries: json.entries.length,
      flagged: [expect.anything()],
    });
  });
});
