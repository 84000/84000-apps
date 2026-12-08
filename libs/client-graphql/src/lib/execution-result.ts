import { CombinedError } from '@urql/core';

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

/** Whether urql's `CombinedError` can read the entry; it throws on null, for one. */
const readable = (entry: unknown) => {
  try {
    new CombinedError({ graphQLErrors: [entry as Error] });
    return true;
  } catch {
    return false;
  }
};

const failure = (response: Response, errors: unknown): CombinedError => {
  const first = (errors as { 0?: { message?: unknown } } | undefined)?.[0];
  if (typeof first?.message === 'string') {
    return new CombinedError({
      graphQLErrors: Array.isArray(errors)
        ? errors.filter(readable)
        : [first as { message: string }],
      response,
    });
  }
  return new CombinedError({
    networkError: new Error(`GraphQL Error (Code: ${response.status})`),
    response,
  });
};

/**
 * The response's `data`. Throws when the request failed or the body is not a
 * GraphQL result.
 */
export const dataOf = (response: Response, body: string): unknown => {
  let result: ExecutionResult | ExecutionResult[];
  try {
    result = parseBody(body, response.headers.get('content-type'));
  } catch (error) {
    if (response.ok) throw error;
    throw failure(response, undefined);
  }

  const single = Array.isArray(result) ? undefined : result;
  const results = single ? [single] : (result as ExecutionResult[]);
  if (!response.ok || results.some(hasErrors)) {
    throw failure(response, single?.errors);
  }
  return single
    ? single.data
    : results.map(({ data, extensions }) => ({
        extensions,
        data,
        errors: undefined,
      }));
};
