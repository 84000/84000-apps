import { selectDictionaries } from './manifest';

const entry = (slug: string, change: Record<string, unknown> = {}) => ({
  slug,
  title: 'Invented',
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
  external_processing: { allowed: false, reason: 'test' },
  machine_generated: false,
  format: 'stardict',
  files: `${slug}/${slug}.ifo`,
  ...change,
});

const select = (entries: unknown[], slugs: string[] | 'all') => {
  const { selected, excluded } = selectDictionaries(
    { dictionaries: entries },
    slugs,
  );
  return { selected: selected.map((d) => d.slug), excluded };
};

describe('selectDictionaries', () => {
  it('selects by slug, once each', () => {
    const entries = [entry('one'), entry('two')];
    expect(select(entries, ['two', 'two']).selected).toEqual(['two']);
  });

  it("selects everything that isn't excluded", () => {
    const entries = [
      entry('one'),
      entry('two', { decision: 'load-restricted' }),
      entry('three', { decision: 'exclude' }),
    ];
    expect(select(entries, 'all')).toEqual({
      selected: ['one', 'two'],
      excluded: ['three'],
    });
  });

  it.each([
    ['no license decision for two', { decision: undefined }],
    ['no license decision for two', { decision: 'exclude' }],
    ['no license decision for two', { decision: 'maybe' }],
    ['unsupported format dsl', { format: 'dsl' }],
    ['manifest entry two', { permission: 'nobody.read' }],
    ['manifest entry two', { typo: true }],
  ])('refuses the whole selection: %s', (message, change) => {
    const entries = [entry('one'), entry('two', change)];
    expect(() => select(entries, ['one', 'two'])).toThrow(message);
  });

  it('refuses a slug the manifest lacks, or has twice', () => {
    expect(() => select([entry('one')], ['two'])).toThrow(
      'no manifest entry for two',
    );
    expect(() => select([entry('one'), entry('one')], ['one'])).toThrow(
      'the same slug',
    );
  });

  it('fails on a missing decision when loading everything', () => {
    const entries = [entry('one'), entry('two', { decision: undefined })];
    expect(() => select(entries, 'all')).toThrow('no license decision for two');
  });
});
