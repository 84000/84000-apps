import type { ComparisonSet } from '@eightyfourthousand/lib-editing/comparison';
import { isRecord, readToolResult } from './tool-result';

/** What the view opens on. */
export type Opening =
  | { status: 'ready'; set: ComparisonSet }
  | { status: 'refused'; problems: string[] }
  | { status: 'missing' };

const isString = (value: unknown): value is string => typeof value === 'string';

const isCell = (value: unknown) =>
  isRecord(value) &&
  (isString(value.text) ||
    isRecord(value.folio) ||
    (Array.isArray(value.options) &&
      value.options.every(
        (option) =>
          isRecord(option) && isString(option.id) && isString(option.text),
      )));

const isItem = (value: unknown) =>
  isRecord(value) &&
  isString(value.id) &&
  isRecord(value.cells) &&
  Object.values(value.cells).every(isCell);

const isColumn = (value: unknown) =>
  isRecord(value) && isString(value.id) && isString(value.label);

/** The input with every `null` dropped: the server reads a null as absent. */
const withoutNulls = (input: unknown): unknown =>
  input === undefined
    ? input
    : JSON.parse(JSON.stringify(input), (_key, value) =>
        value === null ? undefined : value,
      );

/**
 * The comparison set in the open tool's arguments, or `undefined` when they do
 * not have its shape. The server validated the set; this only guards the view.
 */
export function toComparisonSet(input: unknown): ComparisonSet | undefined {
  const args = withoutNulls(input);
  if (!isRecord(args)) return undefined;
  const { columns, items } = args;
  if (!Array.isArray(columns) || !columns.length || !columns.every(isColumn)) {
    return undefined;
  }
  if (!Array.isArray(items) || !items.length || !items.every(isItem)) {
    return undefined;
  }
  return args as ComparisonSet;
}

/** The problems a refused open result names. */
const refusalProblems = (result: unknown): string[] => {
  const read = readToolResult(result);
  const problems = read?.body?.problems;
  if (Array.isArray(problems) && problems.every(isString)) return problems;
  return read?.text ? [read.text] : [];
};

/**
 * Resolves what the view opens on from the host's tool input and result. It
 * always waits for the result, so a set the server refused is never shown.
 * After an accepting result, it waits up to `timeoutMs` for the input.
 */
export function createComparisonOpening({
  timeoutMs = 5000,
}: { timeoutMs?: number } = {}) {
  let set: ComparisonSet | undefined;
  let settle: ((opening: Opening) => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const opened = new Promise<Opening>((resolve) => {
    settle = (opening) => {
      clearTimeout(timer);
      resolve(opening);
    };
  });

  let accepted = false;
  const fromInput = (): Opening =>
    set ? { status: 'ready', set } : { status: 'missing' };
  const waitForInput = () => {
    clearTimeout(timer);
    timer = setTimeout(() => settle?.(fromInput()), timeoutMs);
  };

  return {
    /** The `arguments` of the host's tool-input notification. */
    toolInput(args: unknown) {
      set = toComparisonSet(args) ?? set;
      if (accepted) settle?.(fromInput());
    },

    /** The host's tool-result notification for the open tool. */
    toolResult(result: unknown) {
      if (readToolResult(result)?.isError) {
        settle?.({ status: 'refused', problems: refusalProblems(result) });
        return;
      }
      accepted = true;
      if (set) settle?.(fromInput());
      else waitForInput();
    },

    /** What to open on; the first notification that decides it wins. */
    resolve: () => opened,
  };
}
