import type { DataClient } from '@eightyfourthousand/data-access';
import { TIBETAN_FORMATS } from './format';
import { createWorkLexiconLayer } from './work-lexicon';
import {
  fakeLexiconReader,
  studio,
  WORK,
  type FakeSource,
} from './work-lexicon-fixture';

const setup = (data = studio()) => ({
  data,
  layer: createWorkLexiconLayer(fakeLexiconReader(data)),
});
type Setup = ReturnType<typeof setup>;

const context = () => {
  const memos = new Map<string, Promise<unknown>>();
  return {
    client: {} as DataClient,
    format: { tibetan: 'unicode' as const },
    now: () => 0,
    schedule: () => undefined,
    memo: <T>(key: string, load: () => Promise<T>) => {
      if (!memos.has(key)) memos.set(key, load());
      return memos.get(key) as Promise<T>;
    },
  };
};

const resolve = async (
  { layer }: Setup,
  request: Record<string, unknown> = {},
) => {
  const options = layer.options.parse({ work: 'toh502', ...request });
  const resolution = await layer.resolve(context(), options);
  if (resolution.status !== 'ready' || resolution.kind !== 'generated') {
    throw new Error(`not ready: ${JSON.stringify(resolution)}`);
  }
  return resolution;
};

const files = async (setupOf: Setup, request?: Record<string, unknown>) => {
  const written = await (await resolve(setupOf, request)).generate();
  const entries = written.get('entries.jsonl') ?? '';
  return {
    entries,
    lines: entries
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line)),
    readme: written.get('README.md') ?? '',
  };
};

const versions = async (setupOf: Setup, request?: Record<string, unknown>) =>
  (await resolve(setupOf, request)).dataVersion;

describe('work.lexicon files', () => {
  it('writes one line for each term and entry, in order', async () => {
    const { entries, lines } = await files(setup());
    expect(
      lines.map((l) => [l.wylie, l.source, l.entry, l.from, l.match]),
    ).toEqual([
      ['bla ma', 'negi', 'negi:1', 'both', 'as-written'],
      ['rgyal po', 'mvy', 'mvy:0', 'text', 'as-written'],
      ['rgyal po', 'negi', 'negi:0', 'text', 'as-written'],
      ["sems dpa'", 'negi', 'negi:2', 'text', 'particle-removed'],
      ['slob dpon', 'negi', 'negi:3', 'glossary', 'as-written'],
    ]);
    expect(entries.split('\n')[3]).toBe(
      JSON.stringify({
        wylie: "sems dpa'",
        tibetan: 'སེམས་དཔའ',
        from: 'text',
        headword: "sems dpa'",
        match: 'particle-removed',
        source: 'negi',
        entry: 'negi:2',
        equivalents: [{ language: 'sa', term: 'rājan' }],
        definition: 'the golden parrot ’phrase’ "quoted" རྒྱལ་པོ་ rājā',
      }),
    );
  });

  it('says what is included, left out and counted', async () => {
    const { readme } = await files(setup());
    const lines = readme.split('\n');
    expect(lines).toEqual(
      expect.arrayContaining([
        'The Degé text read is toh502, 2 folio sides.',
        'Glossary terms: 2',
        'Glossary terms not found: 1',
        'Lines: 5',
        '- `negi`: The negi. License: Terms of negi. 4 lines.',
        '- `mvy`: The mvy. License: Terms of mvy. 1 line.',
        '- `secret`: The secret. Needs `editor.edit`.',
        '- `inner`: The inner. Needs `editor.admin`.',
      ]),
    );
    const [included, leftOut] = readme.split('## Left out');
    expect(leftOut).not.toMatch(/`verbs`|`apte`/);
    expect(included).toMatch(/- `apte`: .*no Tibetan headwords/);
    expect(included).toMatch(/- `verbs`: .*all single syllables/);
    expect(included).not.toMatch(/`secret`|`inner`/);
  });

  it('takes only the dictionaries named, and calls none left out', async () => {
    const { lines, readme } = await files(setup(), {
      dictionaries: ['secret', 'mvy'],
    });
    expect(lines.map((l) => l.source)).toEqual(['mvy', 'secret']);
    expect(readme).not.toContain('## Left out');
  });

  it('matches only the glossary when asked, and reads no folios', async () => {
    const setupOf = setup();
    const { lines, readme } = await files(setupOf, { fromText: false });
    expect(lines.map((l) => l.from)).toEqual(['glossary', 'glossary']);
    expect(readme).toContain('The text was not matched');
    expect(setupOf.data.reads).not.toContain('sides');
  });

  it('writes an empty file when nothing is found', async () => {
    const setupOf = setup();
    setupOf.data.names = [];
    const { entries, readme } = await files(setupOf, { fromText: false });
    expect(entries).toBe('');
    expect(readme).toContain('\nGlossary terms: 0\n');
    expect(readme).toContain('\nLines: 0\n');
  });

  it.each([
    ['a work without folios', { sides: [] }, {}, 'toh502'],
    ["a Toh that isn't the work's", {}, { toh: 'toh7' }, 'toh7'],
    ['a work without a Toh', { tohs: [] }, { work: WORK }, 'this work'],
  ])('matches only the glossary for %s', async (_what, some, request, toh) => {
    const { lines, readme } = await files(
      setup({ ...studio(), ...some }),
      request,
    );
    expect(lines.map((l) => l.from)).toEqual(['glossary', 'glossary']);
    expect(readme).toContain(`No Degé folios are recorded for ${toh}`);
  });

  it('names the works on the only side of a work that shares it', async () => {
    const setupOf = setup();
    setupOf.data.sharers = [['a', 'toh501']];
    expect((await files(setupOf)).readme).not.toContain('toh501');
    setupOf.data.sides = setupOf.data.sides.slice(0, 1);
    expect((await files(setupOf)).readme).toContain(
      'also holds text of toh501',
    );
  });

  it('writes the same files for every Tibetan format', () => {
    expect(setup().layer.tibetanFormats).toEqual(TIBETAN_FORMATS);
  });

  it('says a work does not exist', async () => {
    const layer = setup().layer;
    const options = layer.options.parse({ work: 'toh9' });
    expect(await layer.resolve(context(), options)).toMatchObject({
      status: 'not-found',
    });
  });
});

describe('work.lexicon freshness', () => {
  const source = (setupOf: Setup, slug: string): FakeSource => {
    const found = setupOf.data.sources.find((s) => s.slug === slug);
    if (!found) throw new Error(slug);
    return found;
  };

  it('keeps its data version while nothing changes', async () => {
    expect(await versions(setup())).toBe(await versions(setup()));
    const setupOf = setup();
    expect(await versions(setupOf, { dictionaries: ['mvy', 'negi'] })).toBe(
      await versions(setupOf, { dictionaries: ['negi', 'mvy', 'negi'] }),
    );
  });

  it.each([
    ['uuid', 'negi-v2'],
    ['title', 'Another title'],
    ['citation', 'Another citation'],
    ['licenseNote', 'Another license'],
    ['permission', 'editor.edit'],
  ])('changes with the %s of an included dictionary', async (field, value) => {
    const setupOf = setup();
    const before = await versions(setupOf, { dictionaries: ['negi'] });
    Object.assign(source(setupOf, 'negi'), { [field]: value });
    expect(await versions(setupOf, { dictionaries: ['negi'] })).not.toBe(
      before,
    );
  });

  it('changes with what is left out, and with the glossary', async () => {
    const setupOf = setup();
    const seen = new Set([await versions(setupOf)]);
    source(setupOf, 'inner').title = 'Renamed';
    seen.add(await versions(setupOf));
    // A name can change without moving the draft's timestamp.
    setupOf.data.names = [['བླ་མ']];
    seen.add(await versions(setupOf));
    setupOf.data.sides = setupOf.data.sides.slice(1);
    seen.add(await versions(setupOf));
    expect(seen.size).toBe(4);
  });

  it.each<[string, Partial<FakeSource> | null]>([
    ['is replaced', { uuid: 'negi-v2' }],
    ['is restricted', { permission: 'editor.admin' }],
    ['gets another license', { licenseNote: 'Another' }],
    ['is removed', null],
  ])('builds nothing when a dictionary %s meanwhile', async (_what, change) => {
    const setupOf = setup();
    const resolution = await resolve(setupOf);
    setupOf.data.whileReading = () => {
      if (change) Object.assign(source(setupOf, 'negi'), change);
      else {
        setupOf.data.sources = setupOf.data.sources.filter(
          ({ slug }) => slug !== 'negi',
        );
      }
    };
    await expect(resolution.generate()).rejects.toThrow('Try again shortly');
  });

  it('builds nothing when the folios change meanwhile', async () => {
    const setupOf = setup();
    const resolution = await resolve(setupOf);
    setupOf.data.sides = setupOf.data.sides.slice(1);
    await expect(resolution.generate()).rejects.toThrow('Try again shortly');
  });

  it('reads each dictionary once for all the works of a bundle', async () => {
    const { data, layer } = setup();
    const shared = context();
    for (const request of [{ work: 'toh502' }, { work: WORK }]) {
      const resolution = await layer.resolve(
        shared,
        layer.options.parse(request),
      );
      if (resolution.status !== 'ready' || resolution.kind !== 'generated') {
        throw new Error('not ready');
      }
      await resolution.generate();
    }
    expect(data.reads.filter((read) => read.startsWith('forms'))).toEqual([
      'forms negi',
      'forms mvy',
      'forms verbs',
    ]);
  });

  it('checks the dictionaries after its last read of them', async () => {
    const setupOf = setup();
    await files(setupOf);
    expect(setupOf.data.reads.at(-1)).toBe('sources');
  });
});
