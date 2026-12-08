import {
  CombinedError,
  getOperationName,
  stringifyDocument,
  type AnyVariables,
} from '@urql/core';
import type { TypedDocumentNode } from '@graphql-typed-document-node/core';
import { outcomeOf } from './execution-result';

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

type DocumentNode = Parameters<typeof getOperationName>[0];

const printed = new WeakMap<DocumentNode, string>();

/**
 * The document's query text. urql's printer writes `loc` onto what it prints,
 * so it prints a copy, once per document.
 */
const queryText = (document: DocumentNode) => {
  let text = printed.get(document);
  if (text === undefined) {
    text = stringifyDocument({ ...document });
    printed.set(document, text);
  }
  return text;
};

/** The operation's name, when the document holds exactly one operation. */
const operationName = (document: DocumentNode) =>
  document.definitions.filter((node) => node.kind === 'OperationDefinition')
    .length === 1
    ? getOperationName(document)
    : undefined;

/**
 * Sends GraphQL operations over HTTP, one POST per call, and resolves with the
 * operation's `data`.
 *
 * Rejects with the fetch's own error when no response arrived or its body
 * could not be read, with what the header source throws, or with a
 * `TypeError` when the URL is invalid (in both cases nothing is sent), and
 * with a parse error when a successful response is not a GraphQL result. A
 * response with GraphQL errors or an HTTP error status rejects with a
 * `CombinedError`, even alongside `data`.
 */
export class GraphQLClient {
  readonly #url: string;
  readonly #headers: RequestHeaders;

  constructor(url: string, headers: RequestHeaders) {
    this.#url = url;
    this.#headers = headers;
  }

  /** Send one operation and resolve with its `data`. */
  async request<TData, TVariables extends AnyVariables>(
    document: TypedDocumentNode<TData, TVariables>,
    ...[variables, options]: VariablesArgs<TVariables>
  ): Promise<TData> {
    const signal = options?.signal;
    const body = JSON.stringify({
      query: queryText(document),
      variables,
      operationName: operationName(document),
    });
    const url = new URL(this.#url);
    const init: RequestInit = {
      method: 'POST',
      headers: await this.#headers(),
      body,
    };
    if (signal !== undefined) init.signal = signal;

    const response = await fetch(url, init);
    const outcome = outcomeOf(response, await response.text());
    if ('error' in outcome) throw outcome.error;
    return outcome.data as TData;
  }
}

/** The first GraphQL error's message, when the API answered with errors. */
export const graphQLErrorMessage = (error: unknown): string | undefined =>
  error instanceof CombinedError ? error.graphQLErrors[0]?.message : undefined;

/**
 * The resolver's message when the API refused for lack of permission,
 * otherwise `fallback`.
 */
export const permissionDeniedOr = (
  error: unknown,
  fallback: string,
): string => {
  const message = graphQLErrorMessage(error)?.trim() ?? '';
  return message.startsWith('Permission denied') ? message : fallback;
};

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
