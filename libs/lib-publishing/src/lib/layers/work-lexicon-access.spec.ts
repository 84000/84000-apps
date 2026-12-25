import type { DataClient } from '@eightyfourthousand/data-access';
import { untarGzTree } from '../snapshot/archive';
import { getSnapshotBundle, type SnapshotBundleResult } from './bundle';
import type { BundleStore } from './bundle-store';
import { createLayerRegistry } from './registry';
import { createWorkLexiconLayer } from './work-lexicon';
import { fakeLexiconReader, studio } from './work-lexicon-fixture';

const MANAGER = ['editor.read'];
const TRANSLATOR = ['editor.read', 'editor.edit'];
const EDITOR = [...TRANSLATOR, 'editor.admin'];
const READER: string[] = [];

/** Requests by different callers, over one studio and one store of bundles. */
const setup = () => {
  const data = studio();
  const reader = fakeLexiconReader(data);
  const bundles = new Map<string, Buffer>();
  const store: BundleStore = {
    find: async (path) => {
      const body = bundles.get(path);
      return body ? { storedAt: 0, bytes: body.length } : null;
    },
    put: async (path, body) => {
      bundles.set(path, body);
      return true;
    },
    prune: async () => undefined,
    sha256: async () => 'sha',
  };
  const registry = createLayerRegistry({
    layers: [createWorkLexiconLayer(reader)],
  });
  const ask = (held: string[], options: Record<string, unknown> = {}) =>
    getSnapshotBundle({
      client: {} as DataClient,
      request: {
        layers: [{ layer: 'work.lexicon', work: 'toh502', ...options }],
      },
      isGranted: async (permission) => held.includes(permission),
      schedule: () => undefined,
      registry,
      store,
      sign: async ({ path, filename }) => ({
        url: path,
        expiresAt: '',
        filename,
      }),
      now: () => 0,
    });
  /** The slugs that the bundle's lines come from. */
  const sources = (result: SnapshotBundleResult): string[] => {
    if (result.status !== 'ready') throw new Error(JSON.stringify(result));
    const body = bundles.get(result.bundle.parts[0].url);
    if (!body) throw new Error('nothing stored');
    const entries = untarGzTree(body).tree.get('toh502/lexicon/entries.jsonl');
    if (entries === undefined) throw new Error('no entries.jsonl');
    const lines = entries.split('\n').filter(Boolean);
    return [...new Set(lines.map((line) => JSON.parse(line).source))].sort();
  };
  const source = (slug: string) => {
    const found = data.sources.find((s) => s.slug === slug);
    if (!found) throw new Error(slug);
    return found;
  };
  return { data, reader, bundles, ask, sources, source };
};

describe('who may have a work.lexicon bundle', () => {
  // The builds that are meant to fail say so in the log.
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it('gives everyone the same default bundle, with no restricted source', async () => {
    const { ask, sources, bundles } = setup();
    for (const caller of [EDITOR, TRANSLATOR, MANAGER]) {
      expect(sources(await ask(caller))).toEqual(['mvy', 'negi']);
    }
    expect(bundles.size).toBe(1);
  });

  it.each([
    ['one restricted', MANAGER, ['secret'], 'editor.edit'],
    ['one open and one restricted', MANAGER, ['negi', 'secret'], 'editor.edit'],
    ['two, lacking one', TRANSLATOR, ['secret', 'inner'], 'editor.admin'],
    ['an unknown and a restricted', MANAGER, ['nope', 'secret'], 'editor.edit'],
    ['without editor.read', READER, ['negi'], 'editor.read'],
    ['an unknown without editor.read', READER, ['nope'], 'editor.read'],
    ['the defaults without editor.read', READER, undefined, 'editor.read'],
  ])('refuses %s', async (_what, caller, dictionaries, missing) => {
    const { ask, bundles, data } = setup();
    const result = await ask(caller, dictionaries && { dictionaries });
    expect(result).toMatchObject({
      status: 'refused',
      error: expect.stringMatching(/^Permission denied/),
    });
    expect(JSON.stringify(result)).toContain(missing);
    expect(bundles.size).toBe(0);
    // Only the dictionary list was read, which decides what is needed.
    expect(data.reads).toEqual(['sources']);
  });

  it('gives a named dictionary to a caller who holds its permission', async () => {
    const { ask, sources } = setup();
    expect(
      sources(await ask(TRANSLATOR, { dictionaries: ['secret'] })),
    ).toEqual(['secret']);
    expect(
      sources(await ask(EDITOR, { dictionaries: ['secret', 'inner'] })),
    ).toEqual(['inner', 'secret']);
  });

  it('refuses the stored bundle to a caller who lacks its permission', async () => {
    const { ask, bundles } = setup();
    const named = { dictionaries: ['secret', 'negi'] };
    await ask(TRANSLATOR, named);
    expect(await ask(TRANSLATOR, named)).toMatchObject({
      bundle: { cached: true },
    });
    expect(bundles.size).toBe(1);
    expect((await ask(MANAGER, named)).status).toBe('refused');
    const reordered = { dictionaries: ['negi', 'secret', 'negi'] };
    expect((await ask(MANAGER, reordered)).status).toBe('refused');
    expect(await ask(TRANSLATOR, reordered)).toMatchObject({
      bundle: { cached: true },
    });
  });

  it('serves no stored bundle once a dictionary in it is restricted', async () => {
    const { ask, sources, source } = setup();
    const named = { dictionaries: ['mvy'] };
    expect(sources(await ask(MANAGER))).toContain('mvy');
    expect(sources(await ask(MANAGER, named))).toEqual(['mvy']);
    source('mvy').permission = 'editor.edit';
    expect(sources(await ask(MANAGER))).toEqual(['negi']);
    expect(sources(await ask(EDITOR))).toEqual(['negi']);
    expect((await ask(MANAGER, named)).status).toBe('refused');
    expect(sources(await ask(TRANSLATOR, named))).toEqual(['mvy']);
  });

  it('stores nothing when a dictionary is restricted during the build', async () => {
    const { ask, data, source, bundles } = setup();
    data.whileReading = () => {
      source('mvy').permission = 'editor.edit';
    };
    expect(await ask(MANAGER)).toMatchObject({
      status: 'error',
      error: expect.stringContaining('Try again shortly'),
    });
    expect(bundles.size).toBe(0);
  });

  it('builds nothing when the dictionary list cannot be read', async () => {
    const { ask, reader, bundles } = setup();
    reader.readSources = async () => {
      throw new Error('connection refused');
    };
    const result = await ask(EDITOR, { dictionaries: ['negi'] });
    expect(result.status).toBe('error');
    expect(bundles.size).toBe(0);
  });

  it('lists for an unknown slug what that caller can name', async () => {
    const { ask, bundles } = setup();
    const dictionaries = ['negi', 'nope'];
    expect(await ask(MANAGER, { dictionaries })).toEqual({
      status: 'invalid',
      error:
        'No such dictionary: nope. The dictionaries you can name: negi, mvy, verbs, apte.',
    });
    expect(await ask(EDITOR, { dictionaries })).toEqual({
      status: 'invalid',
      error:
        'No such dictionary: nope. The dictionaries you can name: negi, mvy, verbs, apte, secret, inner.',
    });
    expect(bundles.size).toBe(0);
  });

  it('refuses an empty list of dictionaries', async () => {
    const { ask, bundles } = setup();
    expect((await ask(EDITOR, { dictionaries: [] })).status).toBe('invalid');
    expect(bundles.size).toBe(0);
  });
});
