import {
  Client,
  CombinedError,
  createRequest,
  fetchExchange,
  type AnyVariables,
  type GraphQLRequest,
} from '@urql/core';
import type { TypedDocumentNode } from '@graphql-typed-document-node/core';

/** The headers of one request, read as it is sent. */
export type RequestHeaders = () =>
  | Record<string, string>
  | Promise<Record<string, string>>;

/** Per-request options. */
export interface RequestOptions {
  /** Aborts the request. */
  signal?: AbortSignal;
}

/** Variables are optional when the operation requires none. */
type VariablesArgs<V> =
  Record<string, never> extends V
    ? [variables?: V, options?: RequestOptions]
    : [variables: V, options?: RequestOptions];

const operationType = (document: Pick<TypedDocumentNode, 'definitions'>) => {
  for (const definition of document.definitions) {
    if (definition.kind === 'OperationDefinition') return definition.operation;
  }
  return undefined;
};

/**
 * Sends GraphQL operations over HTTP, one POST per call, and resolves with the
 * operation's `data`.
 *
 * Rejects with the fetch's own error when no response arrived (and with
 * whatever the header source throws, in which case nothing is sent), and with
 * a `CombinedError` when the response carries GraphQL errors or an HTTP error
 * status, even alongside `data`.
 */
export class GraphQLClient {
  readonly #client: Client;
  readonly #headers: RequestHeaders;
  // urql shares one in-flight request between identical queries by key; a
  // key of its own per call keeps every call a request of its own.
  // Document keys are never negative.
  #key = 0;

  constructor(url: string, headers: RequestHeaders) {
    this.#headers = headers;
    this.#client = new Client({
      url,
      exchanges: [fetchExchange],
      preferGetMethod: false,
      requestPolicy: 'network-only',
    });
  }

  /** Send one operation and resolve with its `data`. */
  async request<TData, TVariables extends AnyVariables>(
    document: TypedDocumentNode<TData, TVariables>,
    ...[variables, options]: VariablesArgs<TVariables>
  ): Promise<TData> {
    let response: Response | undefined;
    const send = async (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = await this.#headers();
      response = await fetch(input, {
        ...init,
        headers,
        signal: options?.signal ?? init?.signal,
      });
      return response;
    };

    const request: GraphQLRequest<TData, TVariables> = {
      ...createRequest(document, variables as TVariables),
      key: --this.#key,
      // Absent variables stay absent from the body.
      variables: variables as TVariables,
    };
    const context = { fetch: send };
    const kind = operationType(document);
    const source =
      kind === 'query'
        ? this.#client.executeQuery(request, context)
        : kind === 'mutation'
          ? this.#client.executeMutation(request, context)
          : undefined;
    if (!source) throw new Error(`Unsupported operation type: ${kind}`);

    const { data, error } = await source.toPromise();
    if (error?.networkError && !error.response) throw error.networkError;
    if (error) throw error;
    if (response && !response.ok) {
      throw new CombinedError({
        networkError: new Error(
          response.statusText || `HTTP status ${response.status}`,
        ),
        response,
      });
    }
    return data as TData;
  }
}

/** The first GraphQL error's message, when the API answered with errors. */
export const graphQLErrorMessage = (error: unknown): string | undefined =>
  error instanceof CombinedError ? error.graphQLErrors[0]?.message : undefined;

/**
 * What went wrong with a request, worded for a person: the first GraphQL
 * error's message, the HTTP status when the API answered with an error status
 * and no GraphQL error, or the error's own message.
 */
export const requestErrorMessage = (error: unknown): string => {
  const message = graphQLErrorMessage(error);
  if (message !== undefined) return message;
  if (error instanceof CombinedError) {
    const response = error.response as Response | undefined;
    if (response && !response.ok) {
      const text = response.statusText ? ` (${response.statusText})` : '';
      return `The API answered with HTTP ${response.status}${text}.`;
    }
    if (error.networkError) return error.networkError.message;
  }
  return error instanceof Error ? error.message : 'Unknown error';
};
