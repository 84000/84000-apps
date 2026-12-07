import { CombinedError } from '@urql/core';

/** How a request settles once its response body has been read. */
export type Outcome = { data: unknown } | { error: CombinedError };

interface ExecutionResult {
  data?: unknown;
  errors?: unknown;
  extensions?: unknown;
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isGraphQLContentType = (contentType: string | null) => {
  const lower = contentType?.toLowerCase() ?? '';
  return (
    lower.includes('application/graphql-response+json') ||
    lower.includes('application/json')
  );
};

const executionResult = (result: unknown): ExecutionResult => {
  if (typeof result !== 'object' || result === null) {
    throw new Error('Invalid execution result: result is not object');
  }
  const parsed: ExecutionResult = {};
  if ('errors' in result) {
    if (!isPlainObject(result.errors) && !Array.isArray(result.errors)) {
      throw new Error(
        'Invalid execution result: errors is not plain object OR array',
      );
    }
    parsed.errors = result.errors;
  }
  if ('data' in result) {
    if (!isPlainObject(result.data) && result.data !== null) {
      throw new Error('Invalid execution result: data is not plain object');
    }
    parsed.data = result.data;
  }
  if ('extensions' in result) {
    if (!isPlainObject(result.extensions)) {
      throw new Error(
        'Invalid execution result: extensions is not plain object',
      );
    }
    parsed.extensions = result.extensions;
  }
  return parsed;
};

/** A body is one result, or a batch of them. */
const parseBody = (
  body: string,
  contentType: string | null,
): ExecutionResult | ExecutionResult[] => {
  const result: unknown = isGraphQLContentType(contentType)
    ? JSON.parse(body)
    : body;
  if (Array.isArray(result)) return result.map(executionResult);
  if (isPlainObject(result)) return executionResult(result);
  throw new Error(
    `Invalid execution result: result is not object or array. \nGot:\n${String(result)}`,
  );
};

const hasErrors = ({ errors }: ExecutionResult) =>
  Array.isArray(errors) ? errors.length > 0 : Boolean(errors);

const failure = (response: Response, errors: unknown): CombinedError => {
  const first = (errors as { 0?: { message?: unknown } } | undefined)?.[0];
  if (typeof first?.message === 'string') {
    return new CombinedError({
      // urql cannot take an entry that is neither an object nor a string.
      graphQLErrors: Array.isArray(errors)
        ? errors.filter(
            (entry) =>
              typeof entry === 'string' ||
              (typeof entry === 'object' && entry !== null),
          )
        : [first],
      response,
    });
  }
  const reason = response.ok
    ? `GraphQL Error (Code: ${response.status})`
    : response.statusText || `HTTP status ${response.status}`;
  return new CombinedError({ networkError: new Error(reason), response });
};

/**
 * Decides how a request settles from its response, reading the body as the
 * client always has. Throws when a successful response's body is not a
 * GraphQL result.
 */
export const outcomeOf = (response: Response, body: string): Outcome => {
  let result: ExecutionResult | ExecutionResult[] | Error;
  try {
    result = parseBody(body, response.headers.get('content-type'));
  } catch (error) {
    if (response.ok) throw error;
    result = error as Error;
  }

  const single =
    result instanceof Error || Array.isArray(result) ? undefined : result;
  if (!response.ok) return { error: failure(response, single?.errors) };

  const results = Array.isArray(result) ? result : [result as ExecutionResult];
  if (results.some(hasErrors)) {
    return { error: failure(response, single?.errors) };
  }
  return {
    data: single
      ? single.data
      : results.map(({ data, extensions }) => ({
          extensions,
          data,
          errors: undefined,
        })),
  };
};
