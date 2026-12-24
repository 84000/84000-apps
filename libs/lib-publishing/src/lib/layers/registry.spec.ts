import { z } from 'zod';
import { snapshotLayerRegistry } from './default-registry';
import {
  bundleFormatOptions,
  parseBundleFormat,
  unsupportedFormatError,
} from './format';
import {
  canonicalJson,
  checkOnce,
  createLayerRegistry,
  describeLayers,
  MAX_LAYERS_PER_BUNDLE,
  normalizeWorkKey,
  parseLayerRequests,
  refusedLayers,
  requestAccess,
  sourceOption,
  workOption,
} from './registry';
import type { LayerContext, LayerPermission, SnapshotLayer } from './types';

const layer = (
  name: string,
  permission: LayerPermission = 'editor.read',
  options: z.ZodObject = z.strictObject({}),
): SnapshotLayer => ({
  name,
  description: name,
  permission,
  scope: 'canon',
  options,
  sources: ['published'],
  typicalSize: '1 KB',
  prebuilt: false,
  resolve: async () => ({ status: 'not-found', error: 'unused' }),
  readme: () => '',
});

const registry = createLayerRegistry({
  layers: [
    layer('work.notes', 'editor.edit', z.strictObject({ work: workOption() })),
    layer(
      'work.passages',
      'editor.read',
      z.strictObject({ work: workOption(), source: sourceOption('draft') }),
    ),
    layer('etexts.catalog'),
  ],
});

describe('createLayerRegistry', () => {
  it('lists layers by name and finds them', () => {
    expect(registry.layers.map((l) => l.name)).toEqual([
      'etexts.catalog',
      'work.notes',
      'work.passages',
    ]);
    expect(registry.get('work.notes')?.permission).toBe('editor.edit');
    expect(registry.get('work.nope')).toBeUndefined();
  });

  it('refuses undotted, duplicate and preset-unknown names', () => {
    expect(() => createLayerRegistry({ layers: [layer('notes')] })).toThrow(
      /dotted/,
    );
    expect(() =>
      createLayerRegistry({ layers: [layer('a.b'), layer('a.b')] }),
    ).toThrow(/twice/);
    expect(() =>
      createLayerRegistry({
        layers: [layer('a.b')],
        presets: [{ name: 'p', description: '', layers: [{ layer: 'a.c' }] }],
      }),
    ).toThrow(/unknown layer "a.c"/);
  });

  it('registers the studio layers and their presets', () => {
    expect(snapshotLayerRegistry.layers.map((l) => l.name)).toEqual([
      'etexts.catalog',
      'etexts.text',
      'glossary.library',
      'work.annotations',
      'work.bibliography',
      'work.draft',
      'work.folios',
      'work.glossary',
      'work.lexicon',
      'work.passages',
      'work.passages.raw',
    ]);
    expect(snapshotLayerRegistry.presets.map((p) => p.name)).toEqual([
      'work',
      'etexts-catalog',
      'etexts-text',
    ]);
  });
});

describe('parseLayerRequests', () => {
  it('parses options, fills defaults and normalizes works', () => {
    const parsed = parseLayerRequests(registry, [
      { layer: 'work.passages', work: 'Toh 8' },
      { layer: 'etexts.catalog' },
    ]);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.requests.map((r) => [r.layer.name, r.options])).toEqual([
      ['work.passages', { work: 'toh8', source: 'draft' }],
      ['etexts.catalog', {}],
    ]);
  });

  it('collapses duplicate requests', () => {
    const parsed = parseLayerRequests(registry, [
      { layer: 'work.passages', work: 'toh8' },
      { layer: 'work.passages', work: '8', source: 'draft' },
    ]);
    expect(parsed.ok && parsed.requests).toHaveLength(1);
  });

  it('reports every problem at once', () => {
    const parsed = parseLayerRequests(registry, [
      { layer: 'work.nope' },
      { layer: 'work.notes' },
      { layer: 'etexts.catalog', source: 'draft' },
      'etexts.catalog',
    ]);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.error).toMatch(/^Unknown layer: work\.nope\. Known: /);
    expect(parsed.error).toMatch(/layers\[1\] \(work\.notes\).*work/);
    expect(parsed.error).toMatch(/layers\[2\] \(etexts\.catalog\).*source/);
    expect(parsed.error).toMatch(/layers\[3\]: expected/);
  });

  it('refuses an empty or oversized list', () => {
    expect(parseLayerRequests(registry, []).ok).toBe(false);
    expect(parseLayerRequests(registry, undefined).ok).toBe(false);
    const many = Array.from({ length: MAX_LAYERS_PER_BUNDLE + 1 }, () => ({
      layer: 'etexts.catalog',
    }));
    expect(parseLayerRequests(registry, many).ok).toBe(false);
  });
});

/** Nothing in these specs reads through it. */
const context = {} as LayerContext;

describe('requestAccess', () => {
  it('leaves what every studio layer needs as it was', async () => {
    const work = { work: 'toh8' };
    const requests: [Record<string, unknown>, LayerPermission[]][] = [
      [{ layer: 'etexts.catalog' }, ['editor.read']],
      [{ layer: 'etexts.text', collection: 'KD' }, ['editor.read']],
      [{ layer: 'glossary.library' }, ['editor.read']],
      [{ layer: 'work.draft', ...work }, ['editor.read']],
      [{ layer: 'work.folios', ...work }, ['editor.read']],
      ...[
        'work.annotations',
        'work.bibliography',
        'work.glossary',
        'work.passages',
        'work.passages.raw',
      ].flatMap((layer): [Record<string, unknown>, LayerPermission[]][] => [
        [{ layer, ...work }, []],
        [{ layer, ...work, source: 'published' }, []],
        [{ layer, ...work, source: 'draft' }, ['editor.read']],
      ]),
    ];
    for (const [request, needs] of requests) {
      const parsed = parseLayerRequests(snapshotLayerRegistry, [request]);
      if (!parsed.ok) throw new Error(parsed.error);
      expect([
        request,
        await requestAccess(parsed.requests[0], context),
      ]).toEqual([request, { needs }]);
    }
    // What work.lexicon needs depends on stored data; its own spec covers it.
    expect(
      new Set(requests.map(([r]) => r['layer'])).add('work.lexicon'),
    ).toEqual(new Set(snapshotLayerRegistry.layers.map((l) => l.name)));
  });
});

describe('refusedLayers', () => {
  const need = (name: string, ...needs: LayerPermission[]) => ({
    layer: layer(name),
    access: { needs },
  });

  it('names every layer whose permission is missing, and what is missing', async () => {
    const refused = await refusedLayers(
      [need('work.notes', 'editor.edit'), need('work.text', 'editor.read')],
      async (permission) => permission === 'editor.read',
    );
    expect(refused).toEqual({
      layers: ['work.notes'],
      missing: ['editor.edit'],
    });
  });

  it('refuses a request that lacks one of several permissions', async () => {
    const request = need('a.b', 'editor.read', 'editor.edit', 'editor.admin');
    for (const lacked of request.access.needs) {
      expect(await refusedLayers([request], async (p) => p !== lacked)).toEqual(
        { layers: ['a.b'], missing: [lacked] },
      );
    }
    expect(await refusedLayers([request], async () => true)).toEqual({
      layers: [],
      missing: [],
    });
  });

  it('asks nothing of a request that needs nothing', async () => {
    const isGranted = jest.fn(async () => false);
    expect(await refusedLayers([need('a.b')], isGranted)).toEqual({
      layers: [],
      missing: [],
    });
    expect(isGranted).not.toHaveBeenCalled();
  });
});

describe('checkOnce', () => {
  it('asks once per permission', async () => {
    const isGranted = jest.fn(async (p: string) => p === 'editor.read');
    const holds = checkOnce(isGranted);
    expect(
      await Promise.all([
        holds('editor.read'),
        holds('editor.edit'),
        holds('editor.read'),
      ]),
    ).toEqual([true, false, true]);
    expect(isGranted).toHaveBeenCalledTimes(2);
  });

  it('treats a failed check as refused', async () => {
    const holds = checkOnce(async () => {
      throw new Error('rpc down');
    });
    expect(await holds('editor.read')).toBe(false);
  });
});

describe('describeLayers', () => {
  it('lists every layer with its options as JSON Schema', () => {
    const [, , passages] = describeLayers(registry);
    expect(passages).toMatchObject({
      name: 'work.passages',
      permission: 'editor.read',
      options: {
        type: 'object',
        properties: {
          work: { type: 'string' },
          source: { enum: ['draft', 'published'], default: 'draft' },
        },
        required: ['work'],
      },
    });
  });

  it('describes the studio layers', () => {
    expect(() => describeLayers(snapshotLayerRegistry)).not.toThrow();
  });
});

describe('helpers', () => {
  it('normalizes Toh keys and leaves uuids', () => {
    expect(normalizeWorkKey('8')).toBe('toh8');
    expect(normalizeWorkKey('Toh 1-14')).toBe('toh1-14');
    expect(normalizeWorkKey('toh724A')).toBe('toh724a');
    const uuid = '2cd55d9c-a17c-4d9f-9fce-e32e05b0192d';
    expect(normalizeWorkKey(uuid)).toBe(uuid);
  });

  it('serializes objects with sorted keys at every depth', () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: [3, { f: 4, e: 5 }] } })).toBe(
      '{"a":{"c":[3,{"e":5,"f":4}],"d":2},"b":1}',
    );
  });

  it('accepts the known Tibetan formats', () => {
    expect(parseBundleFormat(undefined)).toEqual({
      ok: true,
      format: { tibetan: 'unicode' },
    });
    expect(parseBundleFormat({ tibetan: 'both' })).toEqual({
      ok: true,
      format: { tibetan: 'both' },
    });
    expect(parseBundleFormat({ tibetan: 'wylie' }).ok).toBe(false);
    expect(parseBundleFormat({ script: 'x' }).ok).toBe(false);
  });
});

describe('Tibetan formats per layer', () => {
  const folios = {
    ...layer('work.folios'),
    tibetanFormats: ['unicode', 'ewts', 'both'] as const,
  };
  const passages = layer('work.passages');
  const draft = { ...layer('work.draft'), prebuilt: true };

  it('refuses only layers that do not write the value', () => {
    expect(unsupportedFormatError([folios], { tibetan: 'ewts' })).toBeNull();
    expect(
      unsupportedFormatError([passages], { tibetan: 'unicode' }),
    ).toBeNull();
    expect(
      unsupportedFormatError([folios, passages, passages], { tibetan: 'both' }),
    ).toBe(
      'format.tibetan "both" is not available for work.passages (writes `unicode`). Request it in a separate bundle with a format it writes, or use "unicode" for the whole bundle.',
    );
  });

  it('lists in discovery which layers write which values', () => {
    const [tibetan] = bundleFormatOptions([folios, passages, draft]);
    expect(tibetan.supported).toEqual(['unicode', 'ewts', 'both']);
    expect(tibetan.description).toContain(
      '`ewts` is written by `work.folios`; `both` is written by `work.folios`.',
    );
    expect(tibetan.description).toContain(
      'Generated layers that write only `unicode` (`work.passages`) refuse any other value',
    );
    expect(tibetan.description).toContain(
      'Prebuilt archives (`work.draft`) keep their own format',
    );
    expect(bundleFormatOptions([passages])[0].supported).toEqual(['unicode']);
  });

  it('gives each layer its formats in describeLayers', () => {
    const described = describeLayers(
      createLayerRegistry({ layers: [folios, passages] }),
    );
    expect(described.map((l) => [l.name, l.tibetanFormats])).toEqual([
      ['work.folios', ['unicode', 'ewts', 'both']],
      ['work.passages', ['unicode']],
    ]);
  });

  it('offers ewts and both for the studio layers through work.folios', () => {
    const [tibetan] = bundleFormatOptions(snapshotLayerRegistry.layers);
    expect(tibetan.supported).toEqual(['unicode', 'ewts', 'both']);
    expect(
      describeLayers(snapshotLayerRegistry).map((l) => [
        l.name,
        l.tibetanFormats,
      ]),
    ).toEqual([
      ['etexts.catalog', ['unicode']],
      ['etexts.text', ['unicode']],
      ['glossary.library', ['unicode', 'ewts', 'both']],
      ['work.annotations', ['unicode']],
      ['work.bibliography', ['unicode']],
      ['work.draft', ['unicode']],
      ['work.folios', ['unicode', 'ewts', 'both']],
      ['work.glossary', ['unicode']],
      ['work.lexicon', ['unicode', 'ewts', 'both']],
      ['work.passages', ['unicode']],
      ['work.passages.raw', ['unicode']],
    ]);
  });

  it('names the layers that take ewts and both', () => {
    const [tibetan] = bundleFormatOptions(snapshotLayerRegistry.layers);
    expect(tibetan.description).toContain(
      '`ewts` is written by `glossary.library`, `work.folios`, `work.lexicon`; `both` is written by `glossary.library`, `work.folios`, `work.lexicon`.',
    );
    expect(tibetan.description).toContain(
      'Generated layers that write only `unicode` (`work.annotations`, `work.bibliography`, `work.glossary`, `work.passages`, `work.passages.raw`) refuse any other value',
    );
    expect(tibetan.description).toContain(
      'Prebuilt archives (`etexts.catalog`, `etexts.text`, `work.draft`) keep their own format',
    );
  });
});

describe('work.draft', () => {
  it('reports a snapshot store failure as an error resolution', async () => {
    const failing = {
      from: () => {
        throw new Error('db down');
      },
      rpc: () => {
        throw new Error('db down');
      },
    };
    const layer = snapshotLayerRegistry.get('work.draft');
    const spy = jest
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const resolution = await layer?.resolve(
      {
        client: failing as never,
        format: { tibetan: 'unicode' },
        now: () => 0,
        schedule: () => undefined,
        memo: (_key, load) => load(),
      },
      { work: 'toh8' },
    );
    spy.mockRestore();
    expect(resolution).toMatchObject({ status: 'error' });
  });
});
