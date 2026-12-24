import { GraphQLClient } from '../graphql-client';
import {
  getDictionaries,
  getDictionaryEntry,
  searchDictionaries,
} from './dictionaries';

const fetchMock = jest.fn<Promise<Response>, [URL, RequestInit]>();
const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    headers: { 'Content-Type': 'application/json' },
  });
const client = new GraphQLClient('http://api.test/graphql', () => ({}));

beforeEach(() => {
  fetchMock.mockReset();
  global.fetch = fetchMock as unknown as typeof fetch;
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => jest.restoreAllMocks());

describe('the dictionary requests', () => {
  it('send a search and return its results', async () => {
    const found = {
      total: 0,
      truncated: false,
      dictionaries: [],
      results: [],
    };
    fetchMock.mockResolvedValue(json({ data: { searchDictionaries: found } }));
    const search = { query: 'ka', match: 'prefix' as const, limit: 5 };
    expect(await searchDictionaries({ client, ...search })).toMatchObject({
      data: found,
      error: null,
    });
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body.variables).toEqual(search);
  });

  it('tell an entry that is not there from a failure', async () => {
    fetchMock.mockResolvedValue(json({ data: { dictionaryEntry: null } }));
    expect(await getDictionaryEntry({ client, id: 'one:9' })).toEqual({
      data: null,
      error: null,
    });
  });

  it.each([
    ['the list', () => getDictionaries({ client })],
    ['a search', () => searchDictionaries({ client, query: 'ka' })],
    ['an entry', () => getDictionaryEntry({ client, id: 'one:0' })],
  ])("pass on the API's own words when it refuses %s", async (_, request) => {
    const message = 'Permission denied: editor.read required';
    fetchMock.mockResolvedValue(json({ errors: [{ message }], data: null }));
    expect(await request()).toEqual({ data: null, error: message });
  });
});
