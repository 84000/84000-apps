import {
  listDictionaries,
  searchDictionaries,
  type DictionarySearch,
} from './lookup';
import { fakeDictionaries, type FakeDictionary } from './lookup-fixture';

const LIBRARY: FakeDictionary[] = [
  {
    slug: 'b',
    language: 'bo',
    entries: [
      { headword: 'sems', definition: 'mind' },
      { headword: 'lus', definition: 'body' },
      { headword: 'yid', definition: 'the mind' },
    ],
  },
  {
    slug: 'a',
    language: 'sa',
    definitions: ['sa', 'en'],
    entries: [{ headword: 'citta', definition: 'mind' }],
  },
  {
    slug: 'sanskrit',
    language: 'bo',
    definitions: ['sa'],
    entries: [{ headword: 'sems', definition: 'mind' }],
  },
];

const words = (search: Partial<DictionarySearch> = {}) =>
  ({ query: 'mind', match: 'words', ...search }) as const;

/** A client whose word search gives this answer. */
const answering = (answer: object) => {
  const { client } = fakeDictionaries(LIBRARY);
  Object.assign(client.schema('lexicon'), { rpc: async () => answer });
  return client;
};

describe('a search by words', () => {
  it("returns whole entries in the database's order, and counts them all", async () => {
    const { client, requests } = fakeDictionaries(LIBRARY);
    const found = await searchDictionaries(client, words({ limit: 2 }));
    expect(found).toMatchObject({
      total: 3,
      truncated: true,
      dictionaries: [
        { slug: 'a', title: 'The a', count: 1 },
        { slug: 'b', title: 'The b', count: 2 },
      ],
    });
    expect(found.results.map(({ id }) => id)).toEqual(['b:0', 'b:2']);
    expect(found.results[1]).toMatchObject({
      headword: 'yid',
      definition: 'the mind',
      match: {
        in: 'definition',
        text: 'the mind',
        normalized: 'the mind',
        spellingVariant: false,
      },
    });
    expect(requests.slice(0, 2)).toEqual(['sources', 'search_definitions']);
  });

  it('leaves out a dictionary without English definitions', async () => {
    const { client } = fakeDictionaries(LIBRARY);
    const named = words({ dictionaries: ['sanskrit', 'a'], language: 'en' });
    const { dictionaries } = await searchDictionaries(client, named);
    expect(dictionaries.map(({ slug }) => slug)).toEqual(['a']);
    expect(
      (await listDictionaries(client)).map(({ slug, wordSearch }) => [
        slug,
        wordSearch,
      ]),
    ).toEqual([
      ['a', true],
      ['b', true],
      ['sanskrit', false],
    ]);
  });

  it.each([
    [{ query: ' ' }, /query is needed/],
    [{ language: 'bo', dictionaries: ['nope'] }, /language must be `en`/],
    [{ language: 'sa' }, /language must be `en`/],
    [{ dictionaries: ['nope'] }, /nope.*can search: a, b, sanskrit\./],
    [{ dictionaries: ['sanskrit'] }, /English definitions: a, b\./],
  ] as const)('refuses %j without searching', async (search, message) => {
    const { client, requests } = fakeDictionaries(LIBRARY);
    await expect(
      searchDictionaries(client, words(search as Partial<DictionarySearch>)),
    ).rejects.toThrow(message);
    expect(requests).not.toContain('search_definitions');
  });

  it.each([
    ['no_word', /needs a letter or a digit/],
    ['too_many', /More than 10,000 .*another word.*dictionary/],
  ])(
    'says what is wrong when the database finds %s',
    async (problem, message) => {
      const client = answering({ data: { problem }, error: null });
      await expect(searchDictionaries(client, words())).rejects.toThrow(
        message,
      );
    },
  );

  it('fails when the database does', async () => {
    const client = answering({ data: null, error: { message: 'timeout' } });
    await expect(searchDictionaries(client, words())).rejects.toThrow(
      'timeout',
    );
  });

  // Four requests: the sources, the search, then the entries of one dictionary
  // and the sources again.
  it.each([
    ['before the search', 1],
    ['before its entries are read', 2],
  ])('searches again when a dictionary is replaced %s', async (_, last) => {
    const { client, requests } = fakeDictionaries(LIBRARY, (request) =>
      request <= last ? 'v1' : 'v2',
    );
    const { results } = await searchDictionaries(
      client,
      words({ dictionaries: ['b'] }),
    );
    expect(results.map(({ id }) => id)).toEqual(['b:0', 'b:2']);
    expect(
      requests.filter((name) => name === 'search_definitions'),
    ).toHaveLength(2);
  });
});
