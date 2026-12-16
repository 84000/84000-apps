import type { DataClient } from '../../types';
import {
  getReusableNames,
  nameKey,
  pickReusable,
  readReusableNames,
} from './name-match';

const A = '30000000-0000-4000-8000-000000000001';
const B = '30000000-0000-4000-8000-000000000002';
const n = (i: number) =>
  `50000000-0000-4000-8000-${String(i).padStart(12, '0')}`;

type Row = {
  uuid: string;
  authority_uuid: string;
  language: string | null;
  content: string;
  content_transformed: string | null;
  internal: boolean | null;
  created_at: string | null;
};

const row = (uuid: string, content: string, o: Partial<Row> = {}): Row => ({
  uuid,
  authority_uuid: A,
  language: 'en',
  content,
  content_transformed: null,
  internal: null,
  created_at: '2026-01-01T00:00:00Z',
  ...o,
});

/** A client over a `names` table, recording each query's filters. */
const fakeClient = (table: Row[], { error }: { error?: string } = {}) => {
  const queries: Record<string, unknown>[] = [];
  const from = (name: string) => {
    if (name !== 'names') throw new Error(`unexpected table ${name}`);
    let rows = [...table];
    const filters: Record<string, unknown> = {};
    queries.push(filters);
    const builder = {
      select: () => builder,
      order: () => builder,
      eq: (column: keyof Row, value: unknown) => {
        filters[column] = value;
        rows = rows.filter((r) => r[column] === value);
        return builder;
      },
      in: (column: keyof Row, values: unknown[]) => {
        filters[column] = values;
        rows = rows.filter((r) => values.includes(r[column]));
        return builder;
      },
      limit: (count: number) => {
        rows = rows.slice(0, count);
        return builder;
      },
      then: (resolve: (value: unknown) => unknown) =>
        resolve(
          error
            ? { data: null, error: { message: error } }
            : { data: rows, error: null },
        ),
    };
    return builder;
  };
  return { client: { from } as unknown as DataClient, queries };
};

describe('pickReusable', () => {
  it('takes the oldest row, then the lowest uuid', () => {
    expect(
      pickReusable([
        row(n(3), 'x', { created_at: '2026-03-01T00:00:00Z' }),
        row(n(2), 'x', { created_at: '2026-02-01T00:00:00Z' }),
        row(n(1), 'x', { created_at: '2026-02-01T00:00:00Z' }),
      ])?.uuid,
    ).toBe(n(1));
  });

  it('treats internal null and false alike and never takes an internal row', () => {
    expect(
      pickReusable([
        row(n(1), 'x', { internal: true, created_at: '2025-01-01T00:00:00Z' }),
        row(n(2), 'x', { internal: false }),
        row(n(3), 'x', { internal: null, created_at: '2025-06-01T00:00:00Z' }),
      ])?.uuid,
    ).toBe(n(3));
    expect(pickReusable([row(n(1), 'x', { internal: true })])).toBeUndefined();
  });

  it('puts a row without a creation time last', () => {
    expect(
      pickReusable([
        row(n(1), 'x', { created_at: null }),
        row(n(2), 'x', { created_at: '2026-12-01T00:00:00Z' }),
      ])?.uuid,
    ).toBe(n(2));
  });

  it('matches a text with quotes, commas and parentheses', async () => {
    const odd = 'Approved rendering "Jetavana, (Park)" applied';
    const { client } = fakeClient([row(n(1), odd)]);
    const found = await readReusableNames(client, [
      { authorityUuid: A, language: 'en', content: odd },
    ]);
    expect(
      found.get(nameKey({ authorityUuid: A, language: 'en', content: odd }))
        ?.uuid,
    ).toBe(n(1));
  });

  it('returns the row without its creation time', () => {
    expect(pickReusable([row(n(1), 'x')])).toEqual({
      uuid: n(1),
      authority_uuid: A,
      language: 'en',
      content: 'x',
      content_transformed: null,
      internal: null,
    });
  });
});

describe('readReusableNames', () => {
  const table = [
    row(n(1), 'heavens', { created_at: '2024-01-01T00:00:00Z' }),
    row(n(2), 'heavens', { created_at: '2026-12-15T00:00:00Z' }),
    row(n(3), 'heavens', { language: 'en-GB' }),
    row(n(4), 'Heavens'),
    row(n(5), 'heavens', { authority_uuid: B }),
    row(n(6), 'mtho ris', {
      language: 'Bo-Ltn',
      content_transformed: 'མཐོ་རིས།',
    }),
    row(n(7), 'secret', { internal: true }),
  ];

  it('gives, by key, the row each text reuses: same authority, language and exact content', async () => {
    const { client, queries } = fakeClient(table);
    const found = await readReusableNames(client, [
      { authorityUuid: A, language: 'en', content: 'heavens' },
      { authorityUuid: A, language: 'en', content: 'secret' },
      { authorityUuid: A, language: 'en', content: 'absent' },
      { authorityUuid: A, language: 'Bo-Ltn', content: 'mtho ris' },
      { authorityUuid: B, language: 'en', content: 'heavens' },
    ]);
    expect(
      Object.fromEntries([...found].map(([key, r]) => [key, r.uuid])),
    ).toEqual({
      [nameKey({ authorityUuid: A, language: 'en', content: 'heavens' })]: n(1),
      [nameKey({ authorityUuid: A, language: 'Bo-Ltn', content: 'mtho ris' })]:
        n(6),
      [nameKey({ authorityUuid: B, language: 'en', content: 'heavens' })]: n(5),
    });
    // One query per authority and language.
    expect(queries).toEqual([
      { authority_uuid: A, language: 'en' },
      { authority_uuid: A, language: 'Bo-Ltn' },
      { authority_uuid: B, language: 'en' },
    ]);
  });

  it('reads nothing for no keys', async () => {
    const { client, queries } = fakeClient(table);
    expect((await readReusableNames(client, [])).size).toBe(0);
    expect(queries).toEqual([]);
  });

  it('throws when it cannot read', async () => {
    const { client } = fakeClient(table, { error: 'boom' });
    await expect(
      readReusableNames(client, [
        { authorityUuid: A, language: 'en', content: 'heavens' },
      ]),
    ).rejects.toThrow('Failed reading draft names');
  });
});

describe('getReusableNames', () => {
  it("lists one row per text of the authority's names in a language, the one a save links, by text", async () => {
    const { client, queries } = fakeClient([
      row(n(1), 'heavens', { created_at: '2026-12-15T00:00:00Z' }),
      row(n(2), 'heavens', { created_at: '2024-01-01T00:00:00Z' }),
      row(n(3), 'abode of gods'),
      row(n(4), 'secret', { internal: true }),
      row(n(5), 'heaven', { authority_uuid: B }),
      row(n(6), 'svarga', { language: 'Sa-Ltn' }),
    ]);
    expect(
      await getReusableNames({ client, authorityUuid: A, language: 'en' }),
    ).toEqual([
      {
        uuid: n(3),
        language: 'en',
        content: 'abode of gods',
        contentTransformed: null,
      },
      {
        uuid: n(2),
        language: 'en',
        content: 'heavens',
        contentTransformed: null,
      },
    ]);
    expect(queries).toEqual([{ authority_uuid: A, language: 'en' }]);
  });

  it('is null when the read fails', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const { client } = fakeClient([], { error: 'boom' });
    expect(
      await getReusableNames({ client, authorityUuid: A, language: 'en' }),
    ).toBeNull();
  });
});
