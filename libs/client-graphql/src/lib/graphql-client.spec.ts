import { runInNewContext } from 'node:vm';
import type { TypedDocumentNode } from '@graphql-typed-document-node/core';
import { CombinedError } from '@urql/core';
import { Kind, parse, visit, type StringValueNode } from 'graphql';
import {
  HasPermissionDocument as QUERY,
  PublishReadinessDocument as WITH_FRAGMENT,
  PublishStatusesDocument as NO_VARIABLES,
  type HasPermissionQueryVariables,
} from './generated/graphql';
import {
  GraphQLClient,
  graphQLErrorMessage,
  requestErrorMessage,
  type RequestHeaders,
} from './graphql-client';

const URL = 'http://api.test/graphql';
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });

const fetchMock = jest.fn<Promise<Response>, [URL, RequestInit]>();
const sent = (n = 0) => {
  const [url, init] = fetchMock.mock.calls[n];
  return { url, init, body: JSON.parse(init.body as string) };
};
const client = (headers: RequestHeaders = () => ({ h: 'v' })) =>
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
    expect(url).toBeInstanceOf(globalThis.URL);
    expect(String(url)).toBe(URL);
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ h: 'v' });
    expect(body).toEqual({
      operationName: 'HasPermission',
      query:
        'query HasPermission($permission: Permission!) {\n  hasPermission(permission: $permission)\n}',
      variables: { permission: 'EDITOR_READ' },
    });
  });

  it('sends a document with fragments as one query text', async () => {
    fetchMock.mockResolvedValue(json({ data: { publishReadiness: null } }));
    await client().request(WITH_FRAGMENT, { work: 'toh1' });
    expect(sent().body.query).toBe(
      'query PublishReadiness($work: String!) {\n  publishReadiness(work: $work) {\n    ok\n    errors {\n      ...PublishFindingFields\n    }\n    warnings {\n      ...PublishFindingFields\n    }\n  }\n}\n\nfragment PublishFindingFields on ValidationFinding {\n  rule\n  severity\n  message\n  subjects\n  count\n}',
    );
    expect(WITH_FRAGMENT).not.toHaveProperty('loc');
  });

  it('sends a block string argument with its value intact', async () => {
    fetchMock.mockResolvedValue(json({ data: { a: null } }));
    await client().request(parse('query Q { a(b: """  first""") }'));
    const values: string[] = [];
    visit(parse(sent().body.query), {
      [Kind.STRING]: (node: StringValueNode) => {
        values.push(node.value);
      },
    });
    expect(values).toEqual(['  first']);
  });

  it('accepts variables typed as an interface', async () => {
    interface PermissionVariables {
      permission: string;
    }
    const document: TypedDocumentNode<{ a: null }, PermissionVariables> = parse(
      'query Q($permission: String!) { a(permission: $permission) }',
    );
    fetchMock.mockResolvedValue(json({ data: { a: null } }));
    await client().request<{ a: null }, PermissionVariables>(document, {
      permission: 'EDITOR_READ',
    });
    expect(sent().body.variables).toEqual({ permission: 'EDITOR_READ' });
  });

  it('leaves absent variables out of the body', async () => {
    fetchMock.mockResolvedValue(json({ data: { publishStatuses: [] } }));
    await client().request(NO_VARIABLES);
    expect(sent().body).not.toHaveProperty('variables');
  });

  it('writes the body as JSON.stringify does, whatever the variables hold', async () => {
    fetchMock.mockResolvedValue(json({ data: { hasPermission: true } }));
    const variables = { permission: 'EDITOR_READ', options: { toJSON: true } };

    await client().request(QUERY, variables as never);

    const { init, body } = sent();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(init.body).toBe(
      JSON.stringify({
        query: body.query,
        variables,
        operationName: 'HasPermission',
      }),
    );
  });

  it('sends the variables as they were when called', async () => {
    fetchMock.mockResolvedValue(json({ data: { hasPermission: true } }));
    const variables: HasPermissionQueryVariables = {
      permission: 'EDITOR_READ',
    };

    const call = client().request(QUERY, variables);
    variables.permission = 'EDITOR_EDIT';
    await call;

    expect(sent().body.variables).toEqual({ permission: 'EDITOR_READ' });
  });

  it('rejects with the error JSON.stringify throws, sending nothing', async () => {
    const error = await client()
      .request(QUERY, { permission: 1n } as never)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TypeError);
    expect((error as Error).message).toMatch(/BigInt/);
    expect(fetchMock).not.toHaveBeenCalled();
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

  it('gives fetch no signal when the caller passes none', async () => {
    fetchMock.mockResolvedValue(json({ data: { hasPermission: true } }));
    await client().request(QUERY, { permission: 'EDITOR_READ' });
    expect(sent().init).not.toHaveProperty('signal');
  });

  it('sends in the same tick when the headers are at hand', async () => {
    fetchMock.mockResolvedValue(json({ data: { hasPermission: true } }));
    const call = client().request(QUERY, { permission: 'EDITOR_READ' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await call;
  });

  it('waits for headers that come as a promise from another realm', async () => {
    fetchMock.mockResolvedValue(json({ data: { hasPermission: true } }));
    const other = (code: string) =>
      runInNewContext(code) as Promise<Record<string, string>>;
    await client(() => other('Promise.resolve({ h: "v" })')).request(QUERY, {
      permission: 'EDITOR_READ',
    });
    expect(sent().init.headers).toEqual({ h: 'v' });

    fetchMock.mockClear();
    await expect(
      client(() => other('Promise.reject("no token")')).request(QUERY, {
        permission: 'EDITOR_READ',
      }),
    ).rejects.toBe('no token');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reads the headers when the call is made', async () => {
    fetchMock.mockResolvedValue(json({ data: { hasPermission: true } }));
    const headers = jest.fn(() => ({ h: 'v' }));
    const call = client(headers).request(QUERY, { permission: 'EDITOR_READ' });
    expect(headers).toHaveBeenCalledTimes(1);
    await call;
  });

  it('writes the body before reading the headers', async () => {
    fetchMock.mockResolvedValue(json({ data: { hasPermission: true } }));
    const order: string[] = [];
    const variables = {
      get permission() {
        order.push('body');
        return 'EDITOR_READ' as const;
      },
    };
    await client(() => {
      order.push('headers');
      return {};
    }).request(QUERY, variables);
    expect(order).toEqual(['body', 'headers']);
  });

  it("keeps the caller's signal as it was when called", async () => {
    fetchMock.mockResolvedValue(json({ data: { hasPermission: true } }));
    const controller = new AbortController();
    const options: { signal?: AbortSignal } = { signal: controller.signal };
    let release = () => undefined as void;
    const call = client(
      () =>
        new Promise<Record<string, string>>((resolve) => {
          release = () => resolve({});
        }),
    ).request(QUERY, { permission: 'EDITOR_READ' }, options);
    delete options.signal;
    release();
    await call;
    expect(sent().init.signal).toBe(controller.signal);
  });

  it('rejects an endpoint that is not a URL before reading the headers', async () => {
    const headers = jest.fn(() => ({}));
    await expect(
      new GraphQLClient('/api/graphql', headers).request(QUERY, {
        permission: 'EDITOR_READ',
      }),
    ).rejects.toThrow('Invalid URL');
    expect(headers).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('names no operation when the document holds several', async () => {
    fetchMock.mockResolvedValue(json({ data: {} }));
    const document = {
      ...QUERY,
      definitions: [...QUERY.definitions, ...NO_VARIABLES.definitions],
    };
    await client().request(document, { permission: 'EDITOR_READ' });
    expect(sent().body).not.toHaveProperty('operationName');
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

  it.each([undefined, null])(
    'rejects with what fetch rejected with, even %s',
    async (value) => {
      fetchMock.mockRejectedValue(value);
      const settled = await client()
        .request(QUERY, { permission: 'EDITOR_READ' })
        .then(
          () => 'resolved',
          (error: unknown) => ({ error }),
        );
      expect(settled).toEqual({ error: value });
    },
  );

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
    expect((error as CombinedError).networkError?.message).toBe(
      'GraphQL Error (Code: 502)',
    );
  });
});

describe('GraphQLClient with a successful status', () => {
  const send = (response: Response) => {
    fetchMock.mockResolvedValue(response);
    return client().request(QUERY, { permission: 'EDITOR_READ' });
  };
  const text = (body: string, contentType?: string) =>
    new Response(
      body,
      contentType ? { headers: { 'Content-Type': contentType } } : undefined,
    );

  it('rejects with a SyntaxError when JSON does not parse', async () => {
    await expect(send(text('{', 'application/json'))).rejects.toBeInstanceOf(
      SyntaxError,
    );
  });

  it.each([
    ['an HTML page', text('<html></html>', 'text/html')],
    ['JSON sent as text', text('{"data":{}}', 'text/plain')],
    ['no content type', text('{"data":{}}')],
  ])('rejects %s as not a GraphQL result', async (_, response) => {
    const error = await send(response).catch((e: unknown) => e);
    expect(error).not.toBeInstanceOf(CombinedError);
    expect((error as Error).message).toMatch(
      /^Invalid execution result: result is not object or array\. \nGot:\n/,
    );
  });

  it.each([
    ['data that is not an object', { data: [] }, 'data is not plain object'],
    ['errors that are not a list', { errors: 'no' }, 'errors is not plain'],
    ['extensions that are not an object', { extensions: 1 }, 'extensions'],
  ])('rejects %s', async (_, body, message) => {
    await expect(send(json(body))).rejects.toThrow(message);
  });

  it('resolves undefined when there is neither data nor errors', async () => {
    await expect(send(json({}))).resolves.toBeUndefined();
  });

  it('resolves with data when the error list is empty', async () => {
    await expect(
      send(json({ data: { hasPermission: true }, errors: [] })),
    ).resolves.toEqual({ hasPermission: true });
  });

  it.each([[null], [{ toString: null }]])(
    'keeps the readable GraphQL errors around an entry that is %p',
    async (entry) => {
      const error = await send(
        json({ errors: [{ message: 'no' }, entry, { message: 'last' }] }),
      ).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(CombinedError);
      expect(
        (error as CombinedError).graphQLErrors.map((e) => e.message),
      ).toEqual(['no', 'last']);
    },
  );

  it('keeps every entry of the error list it can read', async () => {
    const error = await send(json({ errors: [{ message: 'no' }, 1] })).catch(
      (e: unknown) => e,
    );
    expect((error as CombinedError).graphQLErrors).toHaveLength(2);
  });

  it('resolves a batch with each result', async () => {
    await expect(
      send(json([{ data: { a: 1 } }, { data: null }])),
    ).resolves.toEqual([
      { data: { a: 1 }, extensions: undefined, errors: undefined },
      { data: null, extensions: undefined, errors: undefined },
    ]);
  });

  it('rejects a batch when any result has errors', async () => {
    const error = await send(
      json([{ data: { a: 1 } }, { errors: [{ message: 'no' }] }]),
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CombinedError);
    expect((error as CombinedError).networkError?.message).toBe(
      'GraphQL Error (Code: 200)',
    );
  });

  it('rejects a batch entry that is not an object', async () => {
    await expect(send(json([1]))).rejects.toThrow(
      'Invalid execution result: result is not object',
    );
  });

  it('rejects when errors is an object rather than a list', async () => {
    const error = await send(json({ errors: { message: 'no' } })).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(CombinedError);
    expect(graphQLErrorMessage(error)).toBeUndefined();
  });

  it('rejects with the AbortError when the body is aborted', async () => {
    const abort = new DOMException('aborted', 'AbortError');
    const response = json({ data: { hasPermission: true } });
    jest.spyOn(response, 'text').mockRejectedValue(abort);
    await expect(send(response)).rejects.toBe(abort);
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

  it('names the code when a successful status carries unreadable errors', async () => {
    expect(await failure(json({ errors: { message: 'no' } }))).toBe(
      'GraphQL Error (Code: 200)',
    );
  });

  it('is never blank when the first GraphQL error has no text', async () => {
    expect(await failure(json({ errors: [{ message: '' }] }))).toBe(
      'The API reported an error without a message.',
    );
    expect(await failure(json({ errors: [{ message: '  ' }] }, 500))).toBe(
      'The API answered with HTTP 500.',
    );
  });

  it('falls back when an error message is not a string', () => {
    const odd = Object.assign(new Error(), { message: 42 });
    expect(requestErrorMessage(odd)).toBe('Unknown error');
  });

  it("is a failed fetch's own message", async () => {
    expect(await failure(new TypeError('fetch failed'))).toBe('fetch failed');
  });
});
