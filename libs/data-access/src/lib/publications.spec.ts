import {
  getTranslationMetadataByToh,
  getTranslationMetadataByUuid,
} from './publications';
import type { DataClient } from './types/client';

const workRow = {
  uuid: 'work-1',
  title: 'The Work',
  description: '',
  tohs: [{ toh: 'toh50' }],
  publicationDate: '2024-01-01',
  publicationVersion: '1.0.0',
  pages: 10,
  restriction: false,
  breadcrumb: 'Kangyur > Section > The Work',
  published_version_uuid: 'version-1',
  publicationStatus: '1',
};

const createClient = (data: unknown) => {
  const selects: Record<string, string> = {};
  const client = {
    from: jest.fn((table: string) => ({
      select: jest.fn((columns: string) => {
        selects[table] = columns;
        type Chain = {
          eq: () => Chain;
          single: () => Promise<{ data: unknown; error: null }>;
        };
        const chain: Chain = {
          eq: jest.fn(() => chain),
          single: jest.fn(async () => ({ data, error: null })),
        };
        return chain;
      }),
    })),
  };
  return { client: client as unknown as DataClient, selects };
};

const columnSet = (columns: string) =>
  columns
    .split(/,(?![^(]*\))/)
    .map((column) => column.trim())
    .filter(Boolean)
    .sort();

describe('getTranslationMetadataByToh', () => {
  it('returns the publication state of the work', async () => {
    const { client, selects } = createClient({
      work_uuid: 'work-1',
      works: workRow,
    });

    const work = await getTranslationMetadataByToh({ client, toh: 'toh50' });

    expect(work).toMatchObject({
      uuid: 'work-1',
      publishedVersionUuid: 'version-1',
      publicationStatus: '1',
    });
    expect(selects.work_toh).toContain('published_version_uuid');
    expect(selects.work_toh).toContain('publicationStatus');
  });

  it('selects the same work columns as the lookup by uuid', async () => {
    const byToh = createClient({ work_uuid: 'work-1', works: workRow });
    const byUuid = createClient(workRow);

    await getTranslationMetadataByToh({ client: byToh.client, toh: 'toh50' });
    await getTranslationMetadataByUuid({
      client: byUuid.client,
      uuid: 'work-1',
    });

    const joined = byToh.selects.work_toh.match(/works!inner\(([\s\S]*)\)$/);
    expect(joined).not.toBeNull();
    expect(columnSet(joined?.[1] ?? '')).toEqual(
      columnSet(byUuid.selects.works),
    );
  });
});
