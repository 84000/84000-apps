import { createBearerGraphQLClient } from './client-ssr';
import { HasPermissionDocument } from './generated/graphql';

jest.mock('server-only', () => ({}));
jest.mock('next/headers', () => ({ cookies: jest.fn() }));
jest.mock('@eightyfourthousand/data-access', () => ({
  CONTENT_SOURCE_HEADER: 'x-84000-content-source',
  contentSourceFromEnv: () => 'published',
}));

describe('createBearerGraphQLClient', () => {
  it('gives fetch its own headers on every request', async () => {
    process.env.NEXT_PUBLIC_GRAPHQL_URL = 'http://api.test/graphql';
    const seen: Record<string, string>[] = [];
    global.fetch = jest.fn(async (_url: unknown, init?: RequestInit) => {
      const headers = init?.headers as Record<string, string>;
      seen.push({ ...headers });
      delete headers['authorization'];
      return new Response('{"data":{"hasPermission":true}}', {
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;

    const client = createBearerGraphQLClient('Bearer t');
    await client.request(HasPermissionDocument, { permission: 'EDITOR_READ' });
    await client.request(HasPermissionDocument, { permission: 'EDITOR_READ' });

    expect(seen.map((headers) => headers['authorization'])).toEqual([
      'Bearer t',
      'Bearer t',
    ]);
  });
});
