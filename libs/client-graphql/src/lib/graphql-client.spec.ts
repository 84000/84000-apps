import { CombinedError } from '@urql/core';
import {
  HasPermissionDocument as QUERY,
  PublishStatusesDocument as NO_VARIABLES,
} from './generated/graphql';
import {
  GraphQLClient,
  graphQLErrorMessage,
  requestErrorMessage,
} from './graphql-client';

const URL = 'http://api.test/graphql';
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });

const fetchMock = jest.fn<Promise<Response>, [string, RequestInit]>();
const sent = (n = 0) => {
  const [url, init] = fetchMock.mock.calls[n];
  return { url, init, body: JSON.parse(init.body as string) };
};
const client = (headers = () => ({ h: 'v' })) =>
  new GraphQLClient(URL, headers);

beforeEach(() => {
  fetchMock.mockReset();
  global.fetch = fetchMock as unknown as typeof fetch;
});

describe('GraphQLClient', () => {
  it('posts a query with exactly the headers it is given', async () => {
    fetchMock.mockResolvedValue(json({ data: { hasPermission: true } }));

    await expect(
      client().request(QUERY, { permission: 'EDITOR_READ' }),
    ).resolves.toEqual({ hasPermission: true });

    const { url, init, body } = sent();
    expect(url).toBe(URL);
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ h: 'v' });
    expect(body).toEqual({
      operationName: 'HasPermission',
      query: expect.stringContaining('hasPermission(permission: $permission)'),
      variables: { permission: 'EDITOR_READ' },
    });
  });

  it('leaves absent variables out of the body', async () => {
    fetchMock.mockResolvedValue(json({ data: { publishStatuses: [] } }));
    await client().request(NO_VARIABLES);
    expect(sent().body).not.toHaveProperty('variables');
  });

  it('sends every call, even identical ones at the same time', async () => {
    fetchMock.mockImplementation(async () =>
      json({ data: { hasPermission: true } }),
    );
    const c = client();
    await Promise.all([
      c.request(QUERY, { permission: 'EDITOR_READ' }),
      c.request(QUERY, { permission: 'EDITOR_READ' }),
    ]);
    await c.request(QUERY, { permission: 'EDITOR_READ' });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("passes the caller's signal to fetch", async () => {
    fetchMock.mockResolvedValue(json({ data: { hasPermission: true } }));
    const controller = new AbortController();
    await client().request(
      QUERY,
      { permission: 'EDITOR_READ' },
      { signal: controller.signal },
    );
    expect(sent().init.signal).toBe(controller.signal);
  });

  it('rejects with what the header source threw, sending nothing', async () => {
    const failure = new Error('no token');
    await expect(
      client(() => {
        throw failure;
      }).request(QUERY, { permission: 'EDITOR_READ' }),
    ).rejects.toBe(failure);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects with the fetch's own error when no response arrives", async () => {
    const failure = new TypeError('fetch failed');
    fetchMock.mockRejectedValue(failure);
    await expect(
      client().request(QUERY, { permission: 'EDITOR_READ' }),
    ).rejects.toBe(failure);
  });

  it.each([
    ['errors and no data', json({ data: null, errors: [{ message: 'no' }] })],
    [
      'errors beside data',
      json({ data: { hasPermission: true }, errors: [{ message: 'no' }] }),
    ],
    ['an error status', json({ errors: [{ message: 'no' }] }, 500)],
  ])('rejects on %s, with the first error', async (_, response) => {
    fetchMock.mockResolvedValue(response);
    const error = await client()
      .request(QUERY, { permission: 'EDITOR_READ' })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CombinedError);
    expect(graphQLErrorMessage(error)).toBe('no');
  });

  it('rejects on an error status even with data and no errors', async () => {
    fetchMock.mockResolvedValue(json({ data: { hasPermission: true } }, 502));
    const error = await client()
      .request(QUERY, { permission: 'EDITOR_READ' })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CombinedError);
    expect(graphQLErrorMessage(error)).toBeUndefined();
  });
});

describe('graphQLErrorMessage', () => {
  it('is undefined for errors that are not GraphQL errors', () => {
    expect(graphQLErrorMessage(new Error('x'))).toBeUndefined();
    expect(graphQLErrorMessage(undefined)).toBeUndefined();
  });
});

describe('requestErrorMessage', () => {
  const failure = async (response: Response | Error) => {
    if (response instanceof Error) fetchMock.mockRejectedValue(response);
    else fetchMock.mockResolvedValue(response);
    return client()
      .request(QUERY, { permission: 'EDITOR_READ' })
      .catch((e: unknown) => requestErrorMessage(e));
  };

  it('is the first GraphQL error, unprefixed', async () => {
    expect(
      await failure(
        json({ errors: [{ message: 'first' }, { message: 'second' }] }),
      ),
    ).toBe('first');
  });

  it('names the HTTP status when there is no GraphQL error', async () => {
    const text = new Response('oops', {
      status: 500,
      statusText: 'Internal Server Error',
      headers: { 'Content-Type': 'text/plain' },
    });
    expect(await failure(text)).toBe(
      'The API answered with HTTP 500 (Internal Server Error).',
    );
    expect(await failure(json({ data: { hasPermission: true } }, 502))).toBe(
      'The API answered with HTTP 502.',
    );
  });

  it("is a failed fetch's own message", async () => {
    expect(await failure(new TypeError('fetch failed'))).toBe('fetch failed');
  });
});
