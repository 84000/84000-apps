/** A half-open span of a passage's stored content. */
export interface Span {
  start: number;
  end: number;
}

/** Whether two spans share at least one character. */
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

/** A span an editor rejected as a use of a glossary term. */
export interface GlossaryInstanceRejection {
  id: string;
  /** The passage's uuid. */
  passage: string;
  anchor?: string;
  start: number;
  end: number;
  text: string;
  rejectedAt: string;
}

/** A rejection holds while its passage still has the rejected text at its span. */
export const holds = (
  r: GlossaryInstanceRejection,
  content: string | undefined,
) => content !== undefined && content.slice(r.start, r.end) === r.text;
