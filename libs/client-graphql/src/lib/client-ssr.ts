import 'server-only';
import { cookies } from 'next/headers';
import {
  CONTENT_SOURCE_HEADER,
  contentSourceFromEnv,
} from '@eightyfourthousand/data-access';
import { getGraphQLUrl } from './config';
import { GraphQLClient } from './graphql-client';

/** The headers every server request carries, as they always have. */
const BASE_HEADERS = {
  accept: 'application/graphql-response+json, application/json',
  'content-type': 'application/json',
};

/** A client that sends the same headers on every request. */
const clientWithHeaders = (url: string, headers: Record<string, string>) => {
  const all = { ...BASE_HEADERS, ...headers };
  return new GraphQLClient(url, () => ({ ...all }));
};

/**
 * Create a GraphQL client for server-side requests (SSR/RSC).
 * Reads auth cookies from the request and forwards them to the GraphQL API.
 *
 * Must be called within a Server Component or Server Action context.
 */
export async function createServerGraphQLClient(): Promise<GraphQLClient> {
  const url = getGraphQLUrl();

  // Get all cookies from the request
  const cookieStore = await cookies();
  const allCookies = cookieStore.getAll();

  // Build cookie header string with encoded values to ensure HTTP header compatibility
  // Cookie values may contain non-ASCII characters which are invalid in HTTP headers (ByteString)
  const cookieHeader = allCookies
    .map((cookie) => `${cookie.name}=${encodeURIComponent(cookie.value)}`)
    .join('; ');

  return clientWithHeaders(url, {
    // Forward cookies for authentication
    ...(cookieHeader ? { cookie: cookieHeader } : {}),
    [CONTENT_SOURCE_HEADER]: contentSourceFromEnv(),
  });
}

/**
 * Create a GraphQL client for build-time requests (generateStaticParams).
 * Does not use cookies since there's no request context during builds.
 *
 * Use this in generateStaticParams and other build-time contexts.
 */
export function createBuildGraphQLClient(): GraphQLClient {
  return clientWithHeaders(getGraphQLUrl(), {
    [CONTENT_SOURCE_HEADER]: contentSourceFromEnv(),
  });
}

/**
 * Create a GraphQL client that authenticates with a bearer `Authorization` header
 * rather than cookies, for server routes whose callers present a token, such as
 * the MCP route. Pass the caller's header unchanged.
 */
export function createBearerGraphQLClient(
  authorization: string,
): GraphQLClient {
  return clientWithHeaders(getGraphQLUrl(), {
    authorization,
    'apollo-require-preflight': 'true',
    [CONTENT_SOURCE_HEADER]: contentSourceFromEnv(),
  });
}
