import {
  createGraphQLClient,
  RequestNotSentError,
  resetGraphQLClient,
  setAccessTokenProvider,
} from './client';
import { HasPermissionDocument } from './generated/graphql';

jest.mock('@eightyfourthousand/data-access', () => ({
  CONTENT_SOURCE_HEADER: 'x-84000-content-source',
  contentSourceFromEnv: () => 'draft',
}));

const HEADERS = {
  'Content-Type': 'application/json',
  'apollo-require-preflight': 'true',
  'x-84000-content-source': 'draft',
};

const fetchMock = jest.fn<Promise<Response>, [unknown, RequestInit?]>(
  async () =>
    new Response('{"data":{"hasPermission":true}}', {
      headers: { 'content-type': 'application/json' },
    }),
);
const ask = () =>
  createGraphQLClient().request(HasPermissionDocument, {
    permission: 'EDITOR_READ',
  });

beforeEach(() => {
  process.env.NEXT_PUBLIC_GRAPHQL_URL = 'http://api.test/graphql';
  fetchMock.mockClear();
  global.fetch = fetchMock as unknown as typeof fetch;
  resetGraphQLClient();
});

describe('createGraphQLClient', () => {
  it('sends a bearer token with exactly its headers', async () => {
    setAccessTokenProvider(async () => 't');
    await ask();
    expect(fetchMock.mock.calls[0][1]?.headers).toEqual({
      ...HEADERS,
      Authorization: 'Bearer t',
    });
  });

  it('sends no Authorization when there is no token', async () => {
    setAccessTokenProvider(async () => null);
    await ask();
    expect(fetchMock.mock.calls[0][1]?.headers).toEqual(HEADERS);
  });

  it('sends nothing when the token provider fails', async () => {
    const failure = new Error('session gone');
    setAccessTokenProvider(async () => {
      throw failure;
    });
    const error = await ask().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RequestNotSentError);
    expect((error as RequestNotSentError).cause).toBe(failure);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
