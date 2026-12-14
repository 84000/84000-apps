/**
 * Saves of a work's verdicts within one second: the archive is append-only
 * and stamped in whole seconds, so each copy must find a free stamp without
 * ever trying to copy over an earlier one, and no verdict may be lost.
 */
import { hasPermission } from '@eightyfourthousand/data-access';
import { createSessionTools } from './index';
import {
  FAKE_DATE_ONLY,
  FakeStorage,
  invoke,
  jsonOf,
} from './session-history.fake-storage';

jest.mock('@eightyfourthousand/data-access', () => ({
  ...jest.requireActual('@eightyfourthousand/data-access'),
  hasPermission: jest.fn(),
}));

const T0 = new Date('2026-12-14T12:00:00.000Z');
const USER = '11111111-1111-4111-8111-111111111111';
const VERDICTS_PATH = 'toh345/stage2/toh345_stage2_verdicts.json';

const INDEX = [
  '| Section     | Item | Category | Confidence | Summary |',
  '| ----------- | ---- | -------- | ---------- | ------- |',
  ...[4, 5, 6].map(
    (n) => `| Translation | ${n}    | Meaning  | high       | x       |`,
  ),
].join('\n');

describe('stage 2 verdicts saved within one second', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: T0, doNotFake: [...FAKE_DATE_ONLY] });
    jest.mocked(hasPermission).mockResolvedValue(true);
  });

  afterEach(() => jest.useRealTimers());

  it('archives each earlier file at its own stamp and loses no verdict', async () => {
    const storage = new FakeStorage();
    storage.put('toh345/stage2/toh345_stage2_findings.md', INDEX);
    const record = createSessionTools(storage.client, USER).find(
      (t) => t.name === 'record-stage2-verdicts',
    ) as Parameters<typeof invoke>[0];

    const archived: string[] = [];
    for (const item of [4, 5, 6]) {
      const result = await invoke(record, {
        toh: 'toh345',
        verdicts: [{ section: 'Translation', item, verdict: 'accepted' }],
      });
      expect(result.isError).toBeUndefined();
      const { archivedPath } = jsonOf(result);
      if (archivedPath) archived.push(archivedPath);
    }

    const { verdicts } = JSON.parse(storage.get(VERDICTS_PATH) as string);
    expect(verdicts.map((v: { item: number }) => v.item)).toEqual([4, 5, 6]);
    expect(
      verdicts.every(
        (v: { savedAt: string }) => v.savedAt === T0.toISOString(),
      ),
    ).toBe(true);
    expect(new Set(archived).size).toBe(2);
    expect(storage.archiveViolations).toEqual([]);
  });
});
