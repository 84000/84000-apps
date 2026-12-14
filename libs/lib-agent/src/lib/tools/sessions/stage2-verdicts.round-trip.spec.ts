/**
 * Stage 2 verdicts round trips through the session tools: real data-access
 * storage code over an in-memory storage client; only the database-backed
 * helpers are stubbed.
 */
import { createHash } from 'node:crypto';
import { hasPermission } from '@eightyfourthousand/data-access';
import { createSessionTools } from './index';
import {
  FAKE_DATE_ONLY,
  FakeStorage,
  invoke,
  jsonOf,
  textOf,
} from './session-history.fake-storage';

jest.mock('@eightyfourthousand/data-access', () => ({
  ...jest.requireActual('@eightyfourthousand/data-access'),
  hasPermission: jest.fn(),
}));

const T0 = new Date('2026-12-14T12:00:00.000Z');
const USER = '11111111-1111-4111-8111-111111111111';

const index = (rows: [string, number, string, string][]) =>
  [
    '| Section | Item | Category | Confidence | Summary |',
    '| ------- | ---- | -------- | ---------- | ------- |',
    ...rows.map(([s, i, c, k]) => `| ${s} | ${i} | ${c} | ${k} | x |`),
  ].join('\n');

const INDEX = index([
  ['Translation', 1, 'Meaning', 'high'],
  ['Translation', 2, 'Style', 'low'],
  ['Notes', 1, '', ''],
]);

const sha256 = (text: string) =>
  createHash('sha256').update(text).digest('hex');

describe('stage 2 verdicts round trip', () => {
  let storage: FakeStorage;
  let tools: ReturnType<typeof createSessionTools>;
  const call = (name: string, args: Record<string, unknown>) =>
    invoke(tools.find((t) => t.name === name) as never, args);
  const record = (args: Record<string, unknown>) =>
    call('record-stage2-verdicts', { toh: 'toh345', ...args });
  const read = (args: Record<string, unknown>) =>
    call('read-session-documents', { verdicts: true, ...args });

  beforeEach(() => {
    jest.useFakeTimers({ now: T0, doNotFake: [...FAKE_DATE_ONLY] });
    jest.mocked(hasPermission).mockResolvedValue(true);
    storage = new FakeStorage();
    tools = createSessionTools(storage.client, USER);
    storage.put('toh345/stage2/toh345_stage2_findings.md', INDEX);
  });

  afterEach(() => jest.useRealTimers());

  it('asks which index when a work has more than one, and files verdicts beside it', async () => {
    storage.put('toh345/stage2/toh345-346_stage2_findings.md', INDEX);
    const verdicts = [{ section: 'Translation', item: 1, verdict: 'accepted' }];

    const ambiguous = await record({ verdicts });
    expect(ambiguous.isError).toBe(true);
    expect(textOf(ambiguous)).toContain('toh345-346_stage2_findings.md');

    const recorded = await record({
      findingsIndex: 'toh345-346_stage2_findings.md',
      verdicts,
    });
    expect(jsonOf(recorded).verdictsFile).toBe(
      'toh345/stage2/toh345-346_stage2_verdicts.json',
    );
    expect(storage.paths('toh345/stage2/toh345_stage2_verdicts')).toEqual([]);
  });

  it('refuses an index name that is not one of the work', async () => {
    const result = await record({
      findingsIndex: '../toh346/stage2/toh346_stage2_findings.md',
      verdicts: [{ section: 'Translation', item: 1, verdict: 'accepted' }],
    });
    expect(result.isError).toBe(true);
    expect(storage.paths('toh346')).toEqual([]);
  });

  it('refuses a work with no findings index', async () => {
    const result = await record({
      toh: 'toh9',
      verdicts: [{ section: 'Translation', item: 1, verdict: 'accepted' }],
    });
    expect(textOf(result)).toContain('no saved Stage 2 findings index');
  });

  it('never overwrites a verdicts file it cannot parse', async () => {
    storage.put('toh345/stage2/toh345_stage2_verdicts.json', '{ broken');
    const result = await record({
      verdicts: [{ section: 'Notes', item: 1, verdict: 'rejected' }],
    });
    expect(result.isError).toBe(true);
    expect(storage.get('toh345/stage2/toh345_stage2_verdicts.json')).toBe(
      '{ broken',
    );
    expect(storage.paths('archive/')).toEqual([]);
  });

  it('keeps the later of two verdicts on one finding in a single call', async () => {
    const result = jsonOf(
      await record({
        verdicts: [
          { section: 'Translation', item: 2, verdict: 'rejected' },
          { section: 'translation', item: 2, verdict: 'accepted' },
        ],
      }),
    );
    expect(result.recorded).toEqual([
      expect.objectContaining({ item: 2, verdict: 'accepted' }),
    ]);
    expect(result.indexRevision).toBe(sha256(INDEX));
  });

  it('replaces a verdict on the same revision and keeps one on an earlier revision', async () => {
    const verdict = (v: string) => ({
      verdicts: [{ section: 'Translation', item: 1, verdict: v }],
    });
    await record(verdict('rejected'));
    jest.setSystemTime(T0.getTime() + 5_000);
    expect(jsonOf(await record(verdict('accepted'))).replaced).toBe(1);

    const RERUN = index([['Translation', 1, 'Style', 'low']]);
    storage.put('toh345/stage2/toh345_stage2_findings.md', RERUN);
    jest.setSystemTime(T0.getTime() + 10_000);
    expect(jsonOf(await record(verdict('modified'))).replaced).toBe(0);

    const stored = JSON.parse(
      storage.get('toh345/stage2/toh345_stage2_verdicts.json') as string,
    );
    expect(
      stored.verdicts.map((v: Record<string, unknown>) => [
        v['verdict'],
        v['category'],
        v['indexRevision'],
      ]),
    ).toEqual([
      ['accepted', 'Meaning', sha256(INDEX)],
      ['modified', 'Style', sha256(RERUN)],
    ]);
  });

  it('names the largest item of the section when refusing one it lacks', async () => {
    const result = await record({
      verdicts: [{ section: 'translation', item: 9, verdict: 'accepted' }],
    });
    expect(textOf(result)).toContain(
      'There is no Translation 9: Translation runs to item 2',
    );
  });

  it('names the index, not a missing verdicts file, when the index cannot be read', async () => {
    storage.put('toh345/stage2/toh345_stage2_findings.md', 'no table here');
    const { unreadable } = jsonOf(await read({ toh: 'toh345' }));
    expect(unreadable).toEqual([
      expect.objectContaining({
        file: 'toh345/stage2/toh345_stage2_findings.md',
      }),
    ]);
  });

  it('shows a reason as text in one table cell, whatever it contains', async () => {
    await record({
      verdicts: [
        {
          section: 'Translation',
          item: 1,
          verdict: 'modified',
          reason: 'Not | a column\n# nor a heading',
        },
      ],
    });
    const { markdown, reports } = jsonOf(await read({ toh: 'toh345' }));
    expect(reports[0].verdicts[0].reason).toBe(
      'Not | a column\n# nor a heading',
    );
    expect(markdown).toContain('Not \\| a column # nor a heading');
    expect(markdown).not.toMatch(/^# nor/m);
  });

  it('lists a verdicts file whose index is gone as unreadable', async () => {
    await record({
      verdicts: [{ section: 'Translation', item: 1, verdict: 'accepted' }],
    });
    storage.files.delete('toh345/stage2/toh345_stage2_findings.md');

    const counts = jsonOf(await read({}));
    expect(counts.works).toEqual([]);
    expect(counts.unreadable).toEqual([
      {
        toh: 'toh345',
        file: 'toh345/stage2/toh345_stage2_verdicts.json',
        error: 'its findings index is not saved',
      },
    ]);
  });

  it('keeps toh required outside the verdicts mode', async () => {
    const result = await call('read-session-documents', {});
    expect(textOf(result)).toContain('A toh is required');
  });

  it('refuses a verdicts read that also asks for documents', async () => {
    for (const extra of [{ history: true }, { stage: 'stage2' }]) {
      const result = await read({ toh: 'toh345', ...extra });
      expect(result.isError).toBe(true);
    }
  });

  it('refuses to record without harness.edit', async () => {
    jest
      .mocked(hasPermission)
      .mockImplementation(
        async ({ permission }) => permission !== 'harness.edit',
      );
    const result = await record({
      verdicts: [{ section: 'Translation', item: 1, verdict: 'accepted' }],
    });
    expect(textOf(result)).toContain('harness.edit');
    expect(storage.paths('toh345/stage2/toh345_stage2_verdicts')).toEqual([]);
  });
});
