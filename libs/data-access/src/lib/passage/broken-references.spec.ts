import type { DataClient } from '../types';
import { getBrokenPassageReferences } from './broken-references';

const row = (uuid: string) => ({
  kind: 'alignment',
  uuid,
  target: `t-${uuid}`,
  work_uuid: 'w',
  toh: 'toh44',
  passage_uuid: null,
  passage_label: null,
  start_folio: '3.a',
  end_folio: '3.b',
});

/** Serves `rows` a range at a time, or fails. */
const client = (rows: unknown[], error?: { message: string }) => {
  const ranges: [number, number][] = [];
  const query = {
    order: () => query,
    range: (from: number, to: number) => {
      ranges.push([from, to]);
      return Promise.resolve(
        error
          ? { data: null, error }
          : { data: rows.slice(from, to + 1), error: null },
      );
    },
  };
  return { client: { rpc: () => query } as unknown as DataClient, ranges };
};

describe('getBrokenPassageReferences', () => {
  it('reads every page and maps each row', async () => {
    const rows = Array.from({ length: 1001 }, (_, i) => row(`r${i}`));
    const read = client(rows);

    const result = await getBrokenPassageReferences({ client: read.client });

    expect(read.ranges).toEqual([
      [0, 999],
      [1000, 1999],
    ]);
    expect(result).toHaveLength(1001);
    expect(result?.[0]).toEqual({
      kind: 'alignment',
      uuid: 'r0',
      target: 't-r0',
      workUuid: 'w',
      toh: 'toh44',
      passageUuid: null,
      passageLabel: null,
      startFolio: '3.a',
      endFolio: '3.b',
    });
  });

  it('is null when the read fails', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const read = client([], { message: 'down' });

    expect(
      await getBrokenPassageReferences({ client: read.client }),
    ).toBeNull();
  });
});
