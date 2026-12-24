import { fakeLexicon } from './lexicon-fixture';
import { loadDictionary, projectHost } from './load';
import type { Dictionary } from './manifest';
import type { DictionaryRows } from './rows';

const dictionary: Dictionary = {
  slug: 'test',
  title: 'Test',
  citation: null,
  license: 'Invented for a test',
  decision: 'load',
  permission: 'editor.read',
  languages: {
    headword: 'bo',
    definition: ['en'],
    headword_spelling: 'wylie',
    key_spelling: null,
  },
  equivalents: null,
  external_processing: { allowed: false, reason: 'Invented for a test' },
  machine_generated: false,
  format: 'stardict',
  files: 'test/test.ifo',
};

/** Rows that say which version they are, one key and one equivalent an entry. */
const version = (name: string, size = 3): DictionaryRows => {
  const positions = Array.from({ length: size }, (_, position) => position);
  return {
    entries: positions.map((position) => ({
      position,
      headword: name,
      headwordNormalized: name,
      definition: name,
      definitionText: name,
    })),
    keys: positions.map((position) => ({
      entryPosition: position,
      position,
      key: name,
      keyNormalized: name,
    })),
    equivalents: positions.map((entryPosition) => ({
      entryPosition,
      position: 0,
      language: 'sa',
      term: name,
      termNormalized: name,
    })),
    checksums: { 'test.ifo': name },
    withoutEquivalents: 0,
    damaged: 0,
  };
};

type Lexicon = ReturnType<typeof fakeLexicon>;
/** Every source, with the versions and number of its entries. */
const sources = ({ tables }: Lexicon) =>
  tables.sources.map(({ uuid, slug, permission }) => {
    const entries = tables.entries.filter((e) => e['source_uuid'] === uuid);
    const versions = [...new Set(entries.map((e) => e['headword']))].join();
    return `${slug} ${permission} ${versions}:${entries.length}`;
  });

describe('loadDictionary', () => {
  it('adds, then leaves the same rows alone, then replaces them', async () => {
    const lexicon = fakeLexicon();
    const load = (rows: DictionaryRows) =>
      loadDictionary(lexicon.client, dictionary, rows);

    expect(await load(version('one'))).toBe('added');
    expect(sources(lexicon)).toEqual(['test editor.read one:3']);

    const before = lexicon.writes.length;
    expect(await load(version('one'))).toBe('unchanged');
    expect(lexicon.writes).toHaveLength(before);

    expect(await load(version('two', 2))).toBe('replaced');
    expect(sources(lexicon)).toEqual(['test editor.read two:2']);
    expect(lexicon.tables.lookup_keys).toHaveLength(2);
    expect(lexicon.tables.equivalents).toHaveLength(2);
  });

  it('updates only the source when only its details change', async () => {
    const lexicon = fakeLexicon();
    await loadDictionary(lexicon.client, dictionary, version('one'));
    const before = lexicon.writes.length;

    const renamed = { ...dictionary, title: 'Renamed' };
    expect(await loadDictionary(lexicon.client, renamed, version('one'))).toBe(
      'source updated',
    );
    expect(lexicon.tables.sources[0]['title']).toBe('Renamed');
    expect(lexicon.writes.slice(before).map((w) => w.method)).toEqual([
      'update',
    ]);
  });

  it('replaces a source that is missing rows', async () => {
    const lexicon = fakeLexicon();
    await loadDictionary(lexicon.client, dictionary, version('one'));
    lexicon.tables.equivalents.pop();
    expect(
      await loadDictionary(lexicon.client, dictionary, version('one')),
    ).toBe('replaced');
  });

  it('keeps every request small', async () => {
    const lexicon = fakeLexicon();
    const load = (rows: DictionaryRows) =>
      loadDictionary(lexicon.client, dictionary, rows);
    await load(version('one', 4_500));
    await load(version('two', 1));

    const inserts = lexicon.writes.filter((w) => w.method === 'insert');
    expect(Math.max(...inserts.map((w) => w.rows.length))).toBe(2_000);
    const deletes = lexicon.writes.filter(
      (w) => w.method === 'delete' && w.table === 'entries',
    );
    expect(deletes).toHaveLength(3);
    expect(sources(lexicon)).toEqual(['test editor.read two:1']);
  });

  it.each([
    ['the first request', 'sources', 'insert'],
    ['the entries', 'entries', 'insert'],
    ['the equivalents', 'equivalents', 'insert'],
    ['the switch', 'sources', 'upsert'],
  ])(
    'keeps the old version when %s fails, and clears what is left next time',
    async (_, table, method) => {
      let failing = false;
      const lexicon = fakeLexicon((write) => {
        if (failing && write.table === table && write.method === method) {
          throw new Error('injected');
        }
      });
      const load = (rows: DictionaryRows) =>
        loadDictionary(lexicon.client, dictionary, rows);
      await load(version('one'));

      failing = true;
      await expect(load(version('two'))).rejects.toThrow('injected');
      const readable = sources(lexicon).filter((s) => s.includes('.read'));
      expect(readable).toEqual(['test editor.read one:3']);

      failing = false;
      expect(await load(version('two'))).toBe('replaced');
      expect(sources(lexicon)).toEqual(['test editor.read two:3']);
    },
  );

  it('clears an old version that a failed run did not finish deleting', async () => {
    let failing = false;
    const lexicon = fakeLexicon((write) => {
      if (failing && write.method === 'delete') throw new Error('injected');
    });
    const load = (rows: DictionaryRows) =>
      loadDictionary(lexicon.client, dictionary, rows);
    await load(version('one'));

    failing = true;
    await expect(load(version('two'))).rejects.toThrow('injected');
    expect(sources(lexicon)).toEqual([
      'test--old editor.admin one:3',
      'test editor.read two:3',
    ]);

    failing = false;
    expect(await load(version('two'))).toBe('unchanged');
    expect(sources(lexicon)).toEqual(['test editor.read two:3']);
  });

  it('does not switch to a version that was stored with rows missing', async () => {
    const lexicon = fakeLexicon((write) => {
      if (write.table === 'equivalents') write.rows.pop();
    });
    await expect(
      loadDictionary(lexicon.client, dictionary, version('one')),
    ).rejects.toThrow('the stored row counts differ from the files');
    expect(sources(lexicon)).toEqual(['test--loading editor.admin one:3']);
  });
});

describe('a request that fails', () => {
  it('says why the network failed', async () => {
    const lexicon = fakeLexicon(() => {
      throw {
        message: 'TypeError: fetch failed',
        details:
          'TypeError: fetch failed\n\nCaused by: Error: no route\n  at x',
      };
    });
    await expect(
      loadDictionary(lexicon.client, dictionary, version('one')),
    ).rejects.toThrow('TypeError: fetch failed (Error: no route)');
  });
});

describe('projectHost', () => {
  it('names the host of the client', () => {
    expect(projectHost(fakeLexicon().client)).toBe('localhost');
  });
});
