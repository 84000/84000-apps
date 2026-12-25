import { cutEntry } from './cut-entry';
import {
  getDictionaryEntry,
  listDictionaries,
  searchDictionaries,
  type DictionarySearch,
} from './lookup';
import { fakeDictionaries, type FakeDictionary } from './lookup-fixture';

const tibetan = (slug: string, ...headwords: string[]): FakeDictionary => ({
  slug,
  language: 'bo',
  entries: headwords.map((headword) => ({ headword })),
});

const search = (dictionaries: FakeDictionary[], request: DictionarySearch) =>
  searchDictionaries(fakeDictionaries(dictionaries).client, request);

const ids = async (dictionaries: FakeDictionary[], request: DictionarySearch) =>
  (await search(dictionaries, request)).results.map((result) => result.id);

const LIBRARY: FakeDictionary[] = [
  tibetan('negi', 'mi g.yo ba', 'byang chub sems'),
  tibetan('mahavyutpatti', 'mi gyo ba', 'mi gyo ba'),
  {
    slug: 'apte',
    language: 'sa',
    citation: 'Apte 1957',
    entries: [{ headword: 'vyuuhaH', normalized: 'vyūhaḥ' }],
  },
  {
    slug: 'glossary',
    language: 'bo',
    entries: [
      {
        headword: 'bkod pa',
        keys: ['vyūha', 'bkod'],
        equivalents: [
          { language: 'sa', term: 'Vyūha' },
          { language: 'en', term: 'Array' },
        ],
      },
    ],
  },
];

describe('searchDictionaries', () => {
  it('puts every exact match before the spelling variants', async () => {
    const { results } = await search(LIBRARY, { query: 'mi g.yo ba' });
    expect(results.map(({ id, match }) => [id, match.spellingVariant])).toEqual(
      [
        ['negi:0', false],
        ['mahavyutpatti:0', true],
        ['mahavyutpatti:1', true],
      ],
    );
  });

  it('finds the ways dictionaries spell a word in Tibetan script', async () => {
    const library = [
      tibetan('a', 'pad ma'),
      tibetan('b', 'padma'),
      tibetan('c', 'pad+ma'),
    ];
    const { results } = await search(library, { query: 'པདྨ' });
    expect(results.map(({ id, match }) => [id, match.spellingVariant])).toEqual(
      [
        ['c:0', false],
        ['b:0', true],
        ['a:0', true],
      ],
    );
  });

  it('finds Sanskrit in headwords and equivalents, and says what matched', async () => {
    const { results } = await search(LIBRARY, {
      query: 'vyūha',
      language: 'sa',
    });
    expect(results.map(({ id, match }) => [id, match])).toEqual([
      [
        'glossary:0',
        {
          in: 'equivalent',
          text: 'Vyūha',
          normalized: 'vyūha',
          spellingVariant: false,
        },
      ],
      [
        'apte:0',
        {
          in: 'headword',
          text: 'vyuuhaH',
          normalized: 'vyūhaḥ',
          spellingVariant: true,
        },
      ],
    ]);
    expect(results[1].dictionary).toEqual({
      slug: 'apte',
      title: 'The apte',
      citation: 'Apte 1957',
    });
  });

  it('finds an entry by its lookup key, in the language of the headwords', async () => {
    const { results } = await search(LIBRARY, { query: 'bkod' });
    expect(results[0].match).toMatchObject({
      in: 'lookupKey',
      text: 'bkod as printed',
    });
    // A Tibetan dictionary's keys aren't searched for Sanskrit.
    const sanskrit = await search(LIBRARY, { query: 'vyūha', language: 'sa' });
    expect(sanskrit.results[0].match.in).toBe('equivalent');
  });

  it('finds English equivalents in any case', async () => {
    expect(await ids(LIBRARY, { query: 'ARRAY', language: 'en' })).toEqual([
      'glossary:0',
    ]);
    expect(await ids(LIBRARY, { query: 'array', language: 'sa' })).toEqual([]);
  });

  it('returns an entry once, with its best match', async () => {
    const dictionary: FakeDictionary = {
      slug: 'one',
      language: 'sa',
      entries: [
        {
          headword: 'ab',
          keys: ['abc', 'a'],
          equivalents: [{ language: 'sa', term: 'a' }],
        },
        { headword: 'x', keys: ['a'] },
        { headword: 'y', equivalents: [{ language: 'sa', term: 'a' }] },
      ],
    };
    const { total, results } = await search([dictionary], {
      query: 'a',
      language: 'sa',
      match: 'prefix',
    });
    expect(total).toBe(3);
    expect(
      results.map(({ id, match }) => [id, match.in, match.normalized]),
    ).toEqual([
      ['one:0', 'headword', 'ab'],
      ['one:1', 'lookupKey', 'a'],
      ['one:2', 'equivalent', 'a'],
    ]);
  });

  it('orders prefix matches shortest first, then by letter, then dictionary', async () => {
    const dictionaries = [
      tibetan('b', 'chos lugs', 'chos', 'chos sku'),
      tibetan('a', 'chos sku', "chos 'dod", 'cho ga'),
    ];
    expect(await ids(dictionaries, { query: 'chos', match: 'prefix' })).toEqual(
      ['b:1', 'a:0', 'b:2', 'a:1', 'b:0'],
    );
  });

  it('never calls a prefix match a spelling variant, or looks for one', async () => {
    const dictionary: FakeDictionary = {
      slug: 'one',
      language: 'sa',
      entries: [{ headword: 'vyūhaḥ' }, { headword: 'vyūha' }],
    };
    const { results } = await search([dictionary], {
      query: 'vyūha',
      match: 'prefix',
    });
    expect(results.map(({ match }) => match.spellingVariant)).toEqual([
      false,
      false,
    ]);
    const longer = { query: 'vyūhaḥ', match: 'prefix' } as const;
    expect(await ids([dictionary], longer)).toEqual(['one:0']);
  });

  it('counts what the limit leaves out, by dictionary', async () => {
    const many = Array(1_050).fill('ka');
    const found = await search([tibetan('b', ...many), tibetan('a', 'ka')], {
      query: 'ka',
      limit: 2,
    });
    expect(found).toMatchObject({
      total: 1_051,
      truncated: true,
      dictionaries: [
        { slug: 'a', count: 1 },
        { slug: 'b', count: 1_050 },
      ],
    });
    expect(found.results.map(({ id }) => id)).toEqual(['a:0', 'b:0']);
  });

  it('returns an empty answer when nothing matches', async () => {
    expect(await search(LIBRARY, { query: 'zzz' })).toEqual({
      total: 0,
      truncated: false,
      dictionaries: [],
      results: [],
    });
  });

  it('refuses a prefix with too many matches before reading any', async () => {
    const { client, requests } = fakeDictionaries([
      tibetan('a', ...Array(10_001).fill('ka')),
      tibetan('b', 'ka'),
    ]);
    const request = { query: 'k', match: 'prefix', language: 'bo' } as const;
    await expect(searchDictionaries(client, request)).rejects.toThrow(
      /longer prefix.*language.*dictionary/,
    );
    expect(requests).toEqual(['sources', 'entries', 'lookup_keys']);
    await expect(
      searchDictionaries(client, { ...request, dictionaries: ['b'] }),
    ).resolves.toMatchObject({ total: 1 });
  });

  it('refuses a prefix whose matches pass the limit only together', async () => {
    const equivalents = (language: 'sa' | 'en') =>
      Array(6_000).fill({
        headword: 'x',
        equivalents: [{ language, term: 'ka' }],
      });
    const dictionary: FakeDictionary = {
      slug: 'one',
      language: 'bo',
      entries: [...equivalents('sa'), ...equivalents('en')],
    };
    const request = { query: 'k', match: 'prefix' } as const;
    await expect(search([dictionary], request)).rejects.toThrow(
      /longer prefix/,
    );
    await expect(
      search([dictionary], { ...request, language: 'en' }),
    ).resolves.toMatchObject({ total: 6_000 });
  });

  it.each([
    [{ query: ' \n' }, /query is needed/],
    [{ query: 'a'.repeat(501) }, /longer than 500/],
    [{ query: 'a', limit: 0 }, /limit/],
    [{ query: 'a', limit: 101 }, /limit/],
    [
      { query: 'a', dictionaries: ['negi', 'nope'] },
      /nope.*apte, glossary, mahavyutpatti, negi/,
    ],
  ])('refuses %j', async (request, message) => {
    await expect(search(LIBRARY, request)).rejects.toThrow(message);
  });

  it('matches a query with quotes and backslashes literally', async () => {
    const dictionary = tibetan('one', 'a "b" \\c');
    expect(await ids([dictionary], { query: 'a "b" \\c' })).toEqual(['one:0']);
  });

  // A search takes six requests: the sources, two counts, one page, then the
  // entries and the sources again.
  it.each([
    ['before its rows are counted', 1],
    ['before its entries are read', 4],
  ])('searches again when a dictionary is replaced %s', async (_, last) => {
    const { client, requests } = fakeDictionaries(
      [tibetan('one', 'ka')],
      (request) => (request <= last ? 'v1' : 'v2'),
    );
    const { results } = await searchDictionaries(client, {
      query: 'ka',
      language: 'bo',
    });
    expect(results.map(({ id }) => id)).toEqual(['one:0']);
    expect(requests.filter((table) => table === 'sources')).toHaveLength(
      last === 1 ? 5 : 6,
    );
  });

  it('gives up when the data never settles', async () => {
    const { client } = fakeDictionaries([tibetan('one', 'ka')], String);
    await expect(
      searchDictionaries(client, { query: 'ka', language: 'bo' }),
    ).rejects.toThrow(/Try again/);
  });
});

describe('copies an import is loading or deleting', () => {
  const dictionaries = [
    tibetan('one', 'ka'),
    tibetan('one--loading', 'ka'),
    tibetan('one--old', 'ka'),
  ];
  const { client } = fakeDictionaries(dictionaries);

  it('are never listed, searched or read', async () => {
    expect((await listDictionaries(client)).map(({ slug }) => slug)).toEqual([
      'one',
    ]);
    expect(await ids(dictionaries, { query: 'ka' })).toEqual(['one:0']);
    expect(await getDictionaryEntry(client, 'one--old:0')).toBeNull();
    await expect(
      searchDictionaries(client, { query: 'ka', dictionaries: ['one--old'] }),
    ).rejects.toThrow(/can search: one\./);
  });
});

describe('listDictionaries', () => {
  it('describes each dictionary, by slug', async () => {
    const { client } = fakeDictionaries(LIBRARY);
    const listed = await listDictionaries(client);
    expect(listed.map(({ slug }) => slug)).toEqual([
      'apte',
      'glossary',
      'mahavyutpatti',
      'negi',
    ]);
    expect(listed[0]).toEqual({
      slug: 'apte',
      title: 'The apte',
      citation: 'Apte 1957',
      headwordLanguage: 'sa',
      definitionLanguages: ['en'],
      machineGenerated: false,
      wordSearch: true,
      entryCount: 1,
    });
  });
});

describe('getDictionaryEntry', () => {
  const { client } = fakeDictionaries(LIBRARY);

  it('reads one entry whole', async () => {
    expect(await getDictionaryEntry(client, 'glossary:0')).toEqual({
      id: 'glossary:0',
      dictionary: { slug: 'glossary', title: 'The glossary', citation: null },
      headword: 'bkod pa',
      headwordLanguage: 'bo',
      headwordNormalized: 'bkod pa',
      definition: 'a meaning',
      equivalents: [
        { language: 'sa', term: 'Vyūha', normalized: 'vyūha' },
        { language: 'en', term: 'Array', normalized: 'array' },
      ],
    });
  });

  it.each([
    'glossary:9',
    'glossary:00',
    'nope:0',
    'glossary',
    'glossary:x',
    '',
    ':1',
  ])('finds nothing for %j', async (id) => {
    expect(await getDictionaryEntry(client, id)).toBeNull();
  });
});

describe('cutEntry', () => {
  const entry = {
    id: 'a:0',
    dictionary: { slug: 'a', title: 'A', citation: null },
    headword: 'ka',
    headwordLanguage: 'bo' as const,
    headwordNormalized: 'ka',
    definition: 'x'.repeat(2_000),
    equivalents: Array(20).fill({ language: 'sa', term: 't', normalized: 't' }),
  };

  it('leaves an entry at the limits whole', () => {
    expect(cutEntry(entry)).toEqual({
      ...entry,
      definitionTruncated: false,
      equivalentsTruncated: false,
    });
  });

  it('cuts a longer definition and list, and says so', () => {
    const cut = cutEntry({
      ...entry,
      definition: `${'x'.repeat(1_999)}\u{1f600}`,
      equivalents: [...entry.equivalents, entry.equivalents[0]],
    });
    expect(cut.definition).toBe('x'.repeat(1_999));
    expect(cut.equivalents).toHaveLength(20);
    expect(cut).toMatchObject({
      definitionTruncated: true,
      equivalentsTruncated: true,
    });
  });
});
