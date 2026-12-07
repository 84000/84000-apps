import {
  Client,
  CombinedError,
  createRequest,
  fetchExchange,
  getOperationName,
  stringifyDocument,
  type AnyVariables,
} from '@urql/core';
import type { TypedDocumentNode } from '@graphql-typed-document-node/core';
import { outcomeOf, type Outcome } from './execution-result';

const SETTLED = '{"data":null}';
const JSON_HEADERS = { 'content-type': 'application/json' };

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
 * Rejects with the fetch's own error when no response arrived or its body
 * could not be read, with what the header source throws (nothing is sent), and
 * with a parse error when a successful response is not a GraphQL result. A
 * response with GraphQL errors or an HTTP error status rejects with a
 * `CombinedError`, even alongside `data`.
 */
export class GraphQLClient {
  readonly #client: Client;
  readonly #headers: RequestHeaders;
  // urql shares one in-flight request between identical queries by key; a
  // key of its own per call, from this counter, keeps every call a request
  // of its own.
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
    // urql never sees the variables: its serializer calls any truthy
    // `toJSON`, and runs a tick later. The key is the call's own.
    const request = {
      ...createRequest(document, {} as TVariables),
      key: --this.#key,
    };
    const body = JSON.stringify({
      query: stringifyDocument(request.query),
      variables,
      operationName: getOperationName(request.query),
    });

    let outcome: Outcome | undefined;
    const send = async (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = await this.#headers();
      const response = await fetch(input, {
        ...init,
        body,
        headers,
        signal: options?.signal ?? init?.signal,
      });
      outcome = outcomeOf(response, await response.text());
      // The outcome is settled; urql gets a stand-in it reads without fault.
      return new Response(SETTLED, { headers: JSON_HEADERS });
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

    const { error } = await source.toPromise();
    if (!outcome)
      throw error?.networkError ?? error ?? new Error('No response');
    if ('error' in outcome) throw outcome.error;
    return outcome.data as TData;
  }
}

/** The first GraphQL error's message, when the API answered with errors. */
export const graphQLErrorMessage = (error: unknown): string | undefined =>
  error instanceof CombinedError ? error.graphQLErrors[0]?.message : undefined;

const UNEXPLAINED = 'The API reported an error without a message.';

/** The text, when it is a string with something in it. */
const said = (text: unknown): string | undefined =>
  typeof text === 'string' && text.trim() ? text : undefined;

/**
 * What went wrong with a request, worded for a person and never blank: the
 * first GraphQL error's message, the HTTP status when the API answered with an
 * error status and no message, or the error's own message.
 */
export const requestErrorMessage = (error: unknown): string => {
  const message = said(graphQLErrorMessage(error));
  if (message) return message;
  if (error instanceof CombinedError) {
    const response = error.response as Response | undefined;
    if (response && !response.ok) {
      const text = response.statusText ? ` (${response.statusText})` : '';
      return `The API answered with HTTP ${response.status}${text}.`;
    }
    return said(error.networkError?.message) ?? UNEXPLAINED;
  }
  return (error instanceof Error && said(error.message)) || 'Unknown error';
};
