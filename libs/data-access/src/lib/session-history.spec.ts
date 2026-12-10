import { NO_SUMMARY, readSessionHistory } from './session-history';
import type { DataClient, TohokuCatalogEntry } from './types';

const TOH = 'toh345' as TohokuCatalogEntry;

type Entry = { id: string | null; name: string };

const folder = (name: string): Entry => ({ id: null, name });
const file = (name: string): Entry => ({ id: name, name });

/**
 * A storage stub keyed by listing prefix and download path. `list` honours
 * `offset` so paging can be exercised; unlisted prefixes are empty folders.
 */
const createClient = ({
  lists = {},
  downloads = {},
  listErrors = [],
}: {
  lists?: Record<string, Entry[]>;
  downloads?: Record<string, string>;
  listErrors?: string[];
}) =>
  ({
    storage: {
      from: () => ({
        list: async (
          prefix: string,
          { limit, offset = 0 }: { limit: number; offset?: number },
        ) =>
          listErrors.includes(prefix)
            ? { data: null, error: { message: 'denied' } }
            : {
                data: (lists[prefix] ?? []).slice(offset, offset + limit),
                error: null,
              },
        download: async (path: string) =>
          downloads[path] == null
            ? {
                data: null,
                error: { message: 'Object not found', status: 404 },
              }
            : { data: { text: async () => downloads[path] }, error: null },
      }),
    },
  }) as unknown as DataClient;

const manifest = (
  timestamp: string,
  files: [string, 'primary' | 'supporting'][],
  extra: Record<string, unknown> = {},
) =>
  JSON.stringify({
    toh: 'toh345',
    stage: 'stage1',
    files: files.map(([filename, role]) => ({
      filename,
      contentType: 'text/markdown',
      role,
    })),
    userUuid: 'user-uuid',
    timestamp,
    ...extra,
  });

const ARCHIVE = 'archive/toh345/stage1';

describe('readSessionHistory', () => {
  it('rebuilds each save, naming only the files that save wrote', async () => {
    const client = createClient({
      lists: {
        [ARCHIVE]: [folder('a.md'), folder('manifest.json')],
        // Saved before the stamps were shared: archived a second early.
        [`${ARCHIVE}/a.md`]: [file('20261201T100004Z.md')],
        [`${ARCHIVE}/manifest.json`]: [file('20261201T100005Z.json')],
      },
      downloads: {
        [`${ARCHIVE}/manifest.json/20261201T100005Z.json`]: manifest(
          '2026-12-01T10:00:00.000Z',
          [['a.md', 'primary']],
        ),
        'toh345/stage1/manifest.json': manifest(
          '2026-12-01T10:00:05.400Z',
          [
            ['a.md', 'primary'],
            ['b.md', 'supporting'],
          ],
          { summary: 'Re-drafted after review.', model: { name: 'claude' } },
        ),
      },
    });

    const { entries } = await readSessionHistory({
      client,
      toh: TOH,
      stage: 'stage1',
    });

    expect(entries).toEqual([
      {
        timestamp: '2026-12-01T10:00:05.400Z',
        stage: 'stage1',
        userUuid: 'user-uuid',
        model: { name: 'claude' },
        summary: 'Re-drafted after review.',
        files: [
          {
            filename: 'a.md',
            contentType: 'text/markdown',
            role: 'primary',
            previousVersionPath: `${ARCHIVE}/a.md/20261201T100004Z.md`,
          },
          {
            filename: 'b.md',
            contentType: 'text/markdown',
            role: 'supporting',
          },
        ],
      },
      {
        timestamp: '2026-12-01T10:00:00.000Z',
        stage: 'stage1',
        userUuid: 'user-uuid',
        summary: NO_SUMMARY,
        files: [
          { filename: 'a.md', contentType: 'text/markdown', role: 'primary' },
        ],
      },
    ]);
  });

  it('leaves out a carried-forward file the save did not name', async () => {
    const client = createClient({
      lists: {
        [ARCHIVE]: [folder('manifest.json')],
        [`${ARCHIVE}/manifest.json`]: [file('20261201T100005Z.json')],
      },
      downloads: {
        [`${ARCHIVE}/manifest.json/20261201T100005Z.json`]: manifest(
          '2026-12-01T10:00:00.000Z',
          [['a.md', 'primary']],
        ),
        'toh345/stage1/manifest.json': manifest('2026-12-01T10:00:05.000Z', [
          ['a.md', 'primary'],
          ['b.md', 'supporting'],
        ]),
      },
    });

    const { entries } = await readSessionHistory({
      client,
      toh: TOH,
      stage: 'stage1',
    });

    expect(entries?.[0].files.map((f) => f.filename)).toEqual(['b.md']);
  });

  it('credits no save with an archive left by a save that never recorded one', async () => {
    const client = createClient({
      lists: {
        [ARCHIVE]: [folder('a.md'), folder('manifest.json')],
        [`${ARCHIVE}/a.md`]: [file('20261201T100100Z.md')],
        [`${ARCHIVE}/manifest.json`]: [file('20261201T100500Z.json')],
      },
      downloads: {
        [`${ARCHIVE}/manifest.json/20261201T100500Z.json`]: manifest(
          '2026-12-01T10:00:00.000Z',
          [['a.md', 'primary']],
        ),
        'toh345/stage1/manifest.json': manifest('2026-12-01T10:05:00.000Z', [
          ['a.md', 'primary'],
          ['b.md', 'supporting'],
        ]),
      },
    });

    const { entries } = await readSessionHistory({
      client,
      toh: TOH,
      stage: 'stage1',
    });

    expect(entries?.[0].files.map((f) => f.filename)).toEqual(['b.md']);
  });

  it('counts a manifest archived twice as one save', async () => {
    const first = manifest('2026-12-01T10:00:00.000Z', [['a.md', 'primary']]);
    const client = createClient({
      lists: {
        [ARCHIVE]: [folder('manifest.json')],
        [`${ARCHIVE}/manifest.json`]: [
          file('20261201T100500Z.json'),
          file('20261201T101000Z.json'),
        ],
      },
      downloads: {
        [`${ARCHIVE}/manifest.json/20261201T100500Z.json`]: first,
        [`${ARCHIVE}/manifest.json/20261201T101000Z.json`]: first,
        'toh345/stage1/manifest.json': manifest('2026-12-01T10:10:00.000Z', [
          ['a.md', 'primary'],
          ['b.md', 'supporting'],
        ]),
      },
    });

    const { entries } = await readSessionHistory({
      client,
      toh: TOH,
      stage: 'stage1',
    });

    expect(entries).toHaveLength(2);
  });

  it('gives a work with no saves an empty history', async () => {
    const { entries, error } = await readSessionHistory({
      client: createClient({}),
      toh: TOH,
    });

    expect(error).toBeUndefined();
    expect(entries).toEqual([]);
  });

  it('fails rather than shortening the history when a listing fails', async () => {
    const result = await readSessionHistory({
      client: createClient({ listErrors: [ARCHIVE] }),
      toh: TOH,
    });

    expect(result.entries).toBeUndefined();
    expect(result.error).toContain(ARCHIVE);
  });

  it('fails when a listed manifest revision cannot be read', async () => {
    const result = await readSessionHistory({
      client: createClient({
        lists: {
          [ARCHIVE]: [folder('manifest.json')],
          [`${ARCHIVE}/manifest.json`]: [file('20261201T100005Z.json')],
        },
      }),
      toh: TOH,
      stage: 'stage1',
    });

    expect(result.entries).toBeUndefined();
  });

  it('pages past a full listing instead of stopping at it', async () => {
    const stamps = Array.from(
      { length: 1001 },
      (_, i) =>
        `20261201T${String(Math.floor(i / 3600)).padStart(2, '0')}${String(
          Math.floor(i / 60) % 60,
        ).padStart(2, '0')}${String(i % 60).padStart(2, '0')}Z`,
    );
    const downloads = Object.fromEntries(
      stamps.map((stamp, i) => [
        `${ARCHIVE}/manifest.json/${stamp}.json`,
        manifest(new Date(Date.UTC(2026, 10, 30, 0, 0, i)).toISOString(), [
          ['a.md', 'primary'],
        ]),
      ]),
    );
    const client = createClient({
      lists: {
        [ARCHIVE]: [folder('manifest.json')],
        [`${ARCHIVE}/manifest.json`]: stamps.map((s) => file(`${s}.json`)),
      },
      downloads,
    });

    const { entries } = await readSessionHistory({
      client,
      toh: TOH,
      stage: 'stage1',
    });

    expect(entries).toHaveLength(1001);
  });
});
