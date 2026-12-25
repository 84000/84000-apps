import { loadFilesSync } from '@graphql-tools/load-files';
import { mergeTypeDefs } from '@graphql-tools/merge';
import { makeExecutableSchema } from '@graphql-tools/schema';
import { graphql } from 'graphql';
import { join } from 'node:path';

import type { GraphQLContext } from '../../context';
import { resolvers } from '../../resolvers';

// The dictionary fields through the real schema and resolvers, with the lookup mocked.

// The editor library is UI code the resolvers reach only for passage fields,
// and Jest cannot load its assets.
jest.mock('@eightyfourthousand/lib-editing', () => ({
  blockFromPassage: () => null,
}));
jest.mock('@eightyfourthousand/data-access', () => ({
  ...jest.requireActual('@eightyfourthousand/data-access'),
  hasPermission: jest.fn(),
}));
jest.mock('@eightyfourthousand/lib-lexicon/ssr', () => ({
  ...jest.requireActual('@eightyfourthousand/lib-lexicon/ssr'),
  listDictionaries: jest.fn(),
  searchDictionaries: jest.fn(),
  getDictionaryEntry: jest.fn(),
}));

const { hasPermission } = jest.requireMock('@eightyfourthousand/data-access');
const lookup = jest.requireMock('@eightyfourthousand/lib-lexicon/ssr');

const schema = makeExecutableSchema({
  typeDefs: mergeTypeDefs(
    loadFilesSync(join(__dirname, '..'), {
      extensions: ['graphql'],
      recursive: true,
    }),
  ),
  resolvers,
});

const supabase = { marker: 'the caller' };
const ask = (source: string, signedIn = true) =>
  graphql({
    schema,
    source,
    contextValue: {
      supabase,
      session: signedIn
        ? { userId: 'u1', email: 'e@x.org', claims: { role: 'manager' } }
        : null,
    } as unknown as GraphQLContext,
  });

const SEARCH = `{ searchDictionaries(query: "ka", language: bo, match: prefix, dictionaries: ["one"], limit: 5) {
  total truncated dictionaries { slug title count }
  results {
    id dictionary { slug title citation } headword headwordLanguage headwordNormalized
    match { in text normalized spellingVariant }
    definition definitionTruncated equivalents { language term normalized } equivalentsTruncated
  }
} }`;
const ENTRY = `{ dictionaryEntry(id: "one:0") { id definition equivalents { term } } }`;
const LIST = `{ dictionaries { slug title citation headwordLanguage definitionLanguages machineGenerated wordSearch entryCount } }`;

const entry = {
  id: 'one:0',
  dictionary: { slug: 'one', title: 'One', citation: null },
  headword: 'ka',
  headwordLanguage: 'bo',
  headwordNormalized: 'ka',
  definition: 'x'.repeat(2_001),
  equivalents: Array(21).fill({ language: 'sa', term: 'T', normalized: 't' }),
};
const match = {
  in: 'lookupKey',
  text: 'ka',
  normalized: 'ka',
  spellingVariant: false,
};
const found = {
  total: 7,
  truncated: true,
  dictionaries: [{ slug: 'one', title: 'One', count: 7 }],
  results: [{ ...entry, match }],
};

beforeEach(() => {
  jest.resetAllMocks();
  hasPermission.mockResolvedValue(true);
  lookup.searchDictionaries.mockResolvedValue(found);
  lookup.getDictionaryEntry.mockResolvedValue(entry);
});

describe('the dictionary fields', () => {
  it.each([LIST, SEARCH, ENTRY])(
    'refuse a caller without editor.read: %s',
    async (query) => {
      hasPermission.mockResolvedValue(false);
      for (const signedIn of [true, false]) {
        const { errors, data } = await ask(query, signedIn);
        expect(errors?.[0].message).toBe(
          'Permission denied: editor.read required',
        );
        expect(Object.values(data ?? {}).filter(Boolean)).toEqual([]);
      }
      expect(lookup.listDictionaries).not.toHaveBeenCalled();
      expect(lookup.searchDictionaries).not.toHaveBeenCalled();
      expect(lookup.getDictionaryEntry).not.toHaveBeenCalled();
    },
  );

  it("search with the caller's own client and cut long results", async () => {
    const { errors, data } = await ask(SEARCH);
    expect(errors).toBeUndefined();
    expect(lookup.searchDictionaries).toHaveBeenCalledWith(supabase, {
      query: 'ka',
      language: 'bo',
      match: 'prefix',
      dictionaries: ['one'],
      limit: 5,
    });
    expect(data?.['searchDictionaries']).toEqual({
      ...found,
      results: [
        {
          ...entry,
          match,
          definition: 'x'.repeat(2_000),
          definitionTruncated: true,
          equivalents: entry.equivalents.slice(0, 20),
          equivalentsTruncated: true,
        },
      ],
    });
  });

  it('take `words`, and say that a definition matched', async () => {
    const inDefinition = { ...match, in: 'definition' };
    lookup.searchDictionaries.mockResolvedValue({
      ...found,
      results: [{ ...entry, match: inDefinition }],
    });
    const { data } = await ask(
      '{ searchDictionaries(query: "ka", match: words) { results { match { in } } } }',
    );
    expect(lookup.searchDictionaries).toHaveBeenCalledWith(
      supabase,
      expect.objectContaining({ query: 'ka', match: 'words' }),
    );
    expect(data).toEqual({
      searchDictionaries: { results: [{ match: { in: 'definition' } }] },
    });
  });

  it('return one entry whole, or null', async () => {
    const whole = await ask(ENTRY);
    expect(whole.data?.['dictionaryEntry']).toMatchObject({
      definition: entry.definition,
      equivalents: entry.equivalents.map(({ term }) => ({ term })),
    });
    lookup.getDictionaryEntry.mockResolvedValue(null);
    expect(await ask(ENTRY)).toEqual({ data: { dictionaryEntry: null } });
  });

  it('list the dictionaries', async () => {
    const dictionary = {
      ...entry.dictionary,
      headwordLanguage: 'bo',
      definitionLanguages: ['sa', 'en'],
      machineGenerated: false,
      wordSearch: true,
      entryCount: 3,
    };
    lookup.listDictionaries.mockResolvedValue([dictionary]);
    const { data } = await ask(LIST);
    expect(data?.['dictionaries']).toEqual([dictionary]);
  });

  it("say what is wrong with a request, and keep a failure's details out", async () => {
    const log = jest
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    lookup.searchDictionaries.mockRejectedValue(
      new lookup.DictionaryRequestError('A query is needed'),
    );
    expect((await ask(SEARCH)).errors?.[0].message).toBe('A query is needed');
    expect(log).not.toHaveBeenCalled();

    lookup.searchDictionaries.mockRejectedValue(new Error('relation "x"'));
    expect((await ask(SEARCH)).errors?.[0].message).toMatch(
      /could not be read/,
    );
    expect(log).toHaveBeenCalled();
  });
});
