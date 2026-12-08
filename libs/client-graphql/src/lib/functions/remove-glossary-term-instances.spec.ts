import { GraphQLClient } from '../graphql-client';
import { removeGlossaryTermInstances } from './remove-glossary-term-instances';

const fetchMock = jest.fn<Promise<Response>, [URL, RequestInit]>();
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const remove = () =>
  removeGlossaryTermInstances({
    client: new GraphQLClient('http://api.test/graphql', () => ({})),
    workUuid: 'w',
    termUuid: 't',
    annotationUuids: ['a'],
  });

beforeEach(() => {
  fetchMock.mockReset();
  global.fetch = fetchMock as unknown as typeof fetch;
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => jest.restoreAllMocks());

describe('removeGlossaryTermInstances', () => {
  it.each([
    [
      'a GraphQL error',
      json({ errors: [{ message: 'Not allowed' }] }),
      'Not allowed',
    ],
    [
      'an error status with no GraphQL error',
      new Response('oops', {
        status: 500,
        statusText: 'Internal Server Error',
        headers: { 'Content-Type': 'text/plain' },
      }),
      'The API answered with HTTP 500 (Internal Server Error).',
    ],
    [
      'a GraphQL error with a blank message',
      json({ errors: [{ message: ' ' }] }),
      'The API reported an error without a message.',
    ],
  ])('words %s for a person', async (_, response, error) => {
    fetchMock.mockResolvedValue(response);
    await expect(remove()).resolves.toEqual({
      removed: [],
      failed: [],
      passages: [],
      error,
    });
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body.operationName).toBe('RemoveGlossaryTermInstances');
    expect(body.query).toContain('removeGlossaryTermInstances(');
  });

  it("words a failed fetch with the fetch's own message", async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(remove()).resolves.toMatchObject({ error: 'Failed to fetch' });
  });
});
