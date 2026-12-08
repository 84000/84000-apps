import { existsSync, readFileSync } from 'node:fs';

/** The non-empty lines of a file, or none when it is missing. */
const lines = (path: string): string[] =>
  existsSync(path)
    ? readFileSync(path, 'utf8').split('\n').filter(Boolean)
    : [];

/** The rows of a JSON-lines file, or none when it is missing. */
export const readJsonl = <T>(path: string): T[] =>
  lines(path).map((l) => JSON.parse(l) as T);

/** The rows of a header-led TSV file, or none when it is missing. */
export function readRows(path: string): Record<string, string | undefined>[] {
  const [head, ...rows] = lines(path).map((l) => l.split('\t'));
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

/** A half-open span of a passage's stored content. */
export interface Span {
  start: number;
  end: number;
}

export const overlaps = (a: Span, b: Span) =>
  a.start < b.end && b.start < a.end;

/** The spans of rows with a `passage`, `start` and `end`, by passage. */
export function spansByPassage(
  rows: { passage?: unknown; start?: unknown; end?: unknown }[],
): Map<string, Span[]> {
  const map = new Map<string, Span[]>();
  for (const r of rows) {
    const range = { start: Number(r.start), end: Number(r.end) };
    const key = r.passage as string;
    map.set(key, [...(map.get(key) ?? []), range]);
  }
  return map;
}
