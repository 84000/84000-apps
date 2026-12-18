/**
 * The part of the ext-apps `App` that calls server tools through the host.
 * Structural, so specs can pass a fake.
 */
export interface ToolCaller {
  callServerTool(params: {
    name: string;
    arguments?: Record<string, unknown>;
  }): Promise<unknown>;
}

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * A tool result's error flag and the text of its first text block, parsed as
 * JSON when it is. `structuredContent` is ignored: some hosts strip it.
 */
export function readToolResult(
  result: unknown,
):
  | { isError: boolean; text: string; body?: Record<string, unknown> }
  | undefined {
  if (!isRecord(result) || !Array.isArray(result.content)) return undefined;
  const block = result.content.find(
    (item): item is { text: string } =>
      isRecord(item) && item.type === 'text' && typeof item.text === 'string',
  );
  const isError = result.isError === true;
  if (!block) return isError ? { isError, text: '' } : undefined;
  try {
    const body: unknown = JSON.parse(block.text);
    if (isRecord(body)) return { isError, text: block.text, body };
  } catch {
    // Not JSON.
  }
  return { isError, text: block.text };
}
