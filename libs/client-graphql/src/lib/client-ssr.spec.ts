import { cookies } from 'next/headers';
import {
  createBearerGraphQLClient,
  createBuildGraphQLClient,
  createServerGraphQLClient,
} from './client-ssr';
import { HasPermissionDocument } from './generated/graphql';
import type { GraphQLClient } from './graphql-client';

jest.mock('server-only', () => ({}));
jest.mock('next/headers', () => ({ cookies: jest.fn() }));
jest.mock('@eightyfourthousand/data-access', () => ({
  CONTENT_SOURCE_HEADER: 'x-84000-content-source',
  contentSourceFromEnv: () => 'published',
}));

const BASE = {
  accept: 'application/graphql-response+json, application/json',
  'content-type': 'application/json',
  'x-84000-content-source': 'published',
};

const ok = () =>
  new Response('{"data":{"hasPermission":true}}', {
    headers: { 'content-type': 'application/json' },
  });
const fetchMock = jest.fn<Promise<Response>, [unknown, RequestInit?]>(
  async () => ok(),
);
const headersSent = (n = 0) => {
  const headers = fetchMock.mock.calls[n][1]?.headers;
  expect(headers).toBeInstanceOf(Headers);
  return Object.fromEntries(headers as Headers);
};
const ask = (client: GraphQLClient) =>
  client.request(HasPermissionDocument, { permission: 'EDITOR_READ' });

beforeEach(() => {
  process.env.NEXT_PUBLIC_GRAPHQL_URL = 'http://api.test/graphql';
  fetchMock.mockReset().mockImplementation(async () => ok());
  global.fetch = fetchMock as unknown as typeof fetch;
  jest.mocked(cookies).mockResolvedValue({
    getAll: () => [{ name: 'sb', value: 'a b' }],
  } as never);
});

describe('server clients', () => {
  it.each([
    [
      'createServerGraphQLClient',
      () => createServerGraphQLClient(),
      { ...BASE, cookie: 'sb=a%20b' },
    ],
    ['createBuildGraphQLClient', async () => createBuildGraphQLClient(), BASE],
    [
      'createBearerGraphQLClient',
      async () => createBearerGraphQLClient('Bearer t'),
      {
        ...BASE,
        authorization: 'Bearer t',
        'apollo-require-preflight': 'true',
      },
    ],
  ])('%s sends exactly its headers', async (_, create, expected) => {
    await ask(await create());
    expect(headersSent()).toEqual(expected);
  });

  it('gives fetch its own headers on every request', async () => {
    const seen: string[] = [];
    fetchMock.mockImplementation(async (_url, init) => {
      const headers = init?.headers as Headers;
      seen.push(String(headers.get('authorization')));
      headers.delete('authorization');
      return ok();
    });
    const client = createBearerGraphQLClient('Bearer t');
    await ask(client);
    await ask(client);
    expect(seen).toEqual(['Bearer t', 'Bearer t']);
  });
});
