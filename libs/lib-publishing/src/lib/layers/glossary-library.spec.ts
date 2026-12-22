import { createHash } from 'node:crypto';
import type { DataClient } from '@eightyfourthousand/data-access';
import { untarGzTree } from '../snapshot/archive';
import type { BundleStore } from './bundle-store';
import { getSnapshotBundle } from './bundle';
import {
  createGlossaryLibraryLayer,
  libraryCell,
  renderGlossaryLibrary,
  type GlossaryLibrarySource,
  type LibraryAuthorityRow,
  type LibraryEntryRow,
  type LibraryWork,
} from './glossary-library';
import { createLayerRegistry } from './registry';

const NOW = Date.parse('2026-12-01T12:00:00Z');
const uuid = (n: number) =>
  `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

const works: LibraryWork[] = [
  { uuid: uuid(1), versionUuid: uuid(101), tohs: ['toh145', 'toh847'] },
  { uuid: uuid(2), versionUuid: uuid(102), tohs: ['toh8'] },
];

const entry = (
  n: number,
  work: LibraryWork,
  term: number,
  authority: number,
  extra: Partial<LibraryEntryRow> = {},
): LibraryEntryRow => ({
  glossary_uuid: uuid(n),
  authority_uuid: uuid(authority),
  work_uuid: work.uuid,
  version_uuid: work.versionUuid,
  english: `term ${n}`,
  alternatives: null,
  wylie: 'kun tu bzang po',
  sanskrit_attested: 'samantabhadra (Attested Source)',
  sanskrit_plain: 'samantabhadra',
  chinese: null,
  pali: null,
  definition: '<p class="definition">A bodhisattva.</p>',
  term_number: term,
  ...extra,
});

const entries = [
  entry(11, works[0], 2, 201),
  entry(12, works[0], 1, 202, { definition: 'Two\tcells\nand \\ a line' }),
  entry(13, works[1], 1, 201, {
    definition: null,
    sanskrit_attested: null,
  }),
];

const authorities: LibraryAuthorityRow[] = [
  {
    uuid: uuid(202),
    headword: 'ānanda',
    headword_language: 'Sa-Ltn',
    definition: null,
  },
  {
    uuid: uuid(201),
    headword: 'samantabhadra',
    headword_language: 'Sa-Ltn',
    definition: '<p>Standard.</p>',
  },
  {
    uuid: uuid(299),
    headword: 'unused',
    headword_language: 'en',
    definition: null,
  },
];

const tsv = (text: string) =>
  text
    .replace(/\n$/, '')
    .split('\n')
    .map((line) => line.split('\t'));

describe('renderGlossaryLibrary', () => {
  it('writes a marked definition without its source wrappers', () => {
    const marked = entry(14, works[0], 3, 201, {
      definition:
        '<div data-definition-source="standard"><p>S.</p></div> <div data-definition-source="work"><p>W.</p></div>',
    });
    const text = renderGlossaryLibrary({
      works,
      entries: [marked],
      authorities,
    }).get('entries.tsv');
    expect(tsv(text ?? '')[1].at(-1)).toBe('<p>S.</p> <p>W.</p>');
  });

  const files = renderGlossaryLibrary({ works, entries, authorities });

  it('writes one entry per line by Toh and term number, Wylie only, no titles', () => {
    const [header, ...rows] = tsv(files.get('entries.tsv') ?? '');
    expect(header).toEqual([
      'uuid',
      'authority',
      'work',
      'toh',
      'english',
      'alternatives',
      'wylie',
      'sanskrit',
      'chinese',
      'pali',
      'definition',
    ]);
    expect(rows.map((r) => [r[0], r[3]])).toEqual([
      [uuid(13), 'toh8'],
      [uuid(12), 'toh145,toh847'],
      [uuid(11), 'toh145,toh847'],
    ]);
    expect(rows[2]).toEqual([
      uuid(11),
      uuid(201),
      uuid(1),
      'toh145,toh847',
      'term 11',
      '',
      'kun tu bzang po',
      'samantabhadra (Attested Source)',
      '',
      '',
      '<p class="definition">A bodhisattva.</p>',
    ]);
    expect(rows[1][10]).toBe('Two\\tcells\\nand \\\\ a line');
    expect(rows[0][10]).toBe('');
    expect(rows[0][7]).toBe('samantabhadra');
  });

  it('writes each authority the entries use, with its standard definition', () => {
    const [header, ...rows] = tsv(files.get('authorities.tsv') ?? '');
    expect(header).toEqual([
      'uuid',
      'headword',
      'headword_language',
      'definition',
    ]);
    expect(rows).toEqual([
      [uuid(201), 'samantabhadra', 'Sa-Ltn', '<p>Standard.</p>'],
      [uuid(202), 'ānanda', 'Sa-Ltn', ''],
    ]);
  });
});

describe('libraryCell', () => {
  it('escapes only backslash, tab, newline and return', () => {
    expect(libraryCell('a\\b\tc\nd\re "f" <g>')).toBe(
      'a\\\\b\\tc\\nd\\re "f" <g>',
    );
    expect(libraryCell(null)).toBe('');
  });
});

const fakeSource = ({ republished = false } = {}) => {
  const calls: string[] = [];
  let reads = 0;
  const source: GlossaryLibrarySource = {
    works: async () => {
      calls.push('works');
      reads += 1;
      return republished && reads > 1
        ? [{ ...works[0], versionUuid: uuid(999) }, works[1]]
        : works;
    },
    entries: async (_client, versions) => {
      calls.push(`entries:${[...versions].sort().join(',')}`);
      return entries;
    },
    authorities: async () => {
      calls.push('authorities');
      return authorities;
    },
  };
  return { source, calls };
};

const setup = ({
  data = fakeSource(),
  granted = async () => true,
}: {
  data?: ReturnType<typeof fakeSource>;
  granted?: (permission: string) => Promise<boolean>;
} = {}) => {
  const objects = new Map<string, Buffer>();
  const store: BundleStore = {
    find: async (path) =>
      objects.has(path)
        ? { storedAt: NOW, bytes: objects.get(path)?.length ?? 0 }
        : null,
    put: async (path, body) => {
      objects.set(path, body);
      return true;
    },
    prune: async () => undefined,
    sha256: async (_bucket, path) =>
      createHash('sha256')
        .update(objects.get(path) ?? '')
        .digest('hex'),
  };
  const run = () =>
    getSnapshotBundle({
      client: {} as DataClient,
      request: { layers: [{ layer: 'glossary.library' }] },
      isGranted: granted,
      schedule: () => undefined,
      registry: createLayerRegistry({
        layers: [createGlossaryLibraryLayer(data.source)],
      }),
      store,
      sign: async ({ path, filename }) => ({
        url: `https://storage.test/${path}`,
        expiresAt: new Date(NOW + 900_000).toISOString(),
        filename,
      }),
      now: () => NOW,
    });
  return { run, objects, data };
};

describe('glossary.library', () => {
  it('refuses a caller without editor.read and builds nothing', async () => {
    const { run, data } = setup({ granted: async () => false });
    const result = await run();
    expect(result).toMatchObject({
      status: 'refused',
      refusedLayers: ['glossary.library'],
    });
    expect(data.calls).toEqual([]);
  });

  it('bundles the live published versions’ entries for a caller with editor.read', async () => {
    const { run, objects, data } = setup({
      granted: async (p) => p === 'editor.read',
    });
    const result = await run();
    if (result.status !== 'ready') throw new Error(JSON.stringify(result));
    expect(result.bundle.layers[0]).toMatchObject({
      layer: 'glossary.library',
      dir: 'glossary-library',
      dataVersion: expect.stringMatching(/^v1:published:[0-9a-f]{16}:day:\d+$/),
    });
    expect(data.calls).toContain(`entries:${uuid(101)},${uuid(102)}`);
    const [body] = objects.values();
    const { tree } = untarGzTree(body);
    const paths = [...tree.keys()].filter((p) =>
      p.includes('glossary-library/'),
    );
    expect(
      paths.map((p) => p.slice(p.indexOf('glossary-library/'))).sort(),
    ).toEqual([
      'glossary-library/authorities.tsv',
      'glossary-library/entries.tsv',
    ]);
    const readme = [...tree.entries()].find(([p]) =>
      p.endsWith('README.md'),
    )?.[1];
    expect(readme).toMatch(/## glossary\.library/);
    expect(readme).toMatch(/Wylie only/);
  });

  it('refuses to finish when a work is republished while it reads', async () => {
    const { run } = setup({ data: fakeSource({ republished: true }) });
    const result = await run();
    expect(result.status).toBe('error');
    expect(JSON.stringify(result)).toMatch(
      /published while glossary\.library was read/,
    );
  });
});
