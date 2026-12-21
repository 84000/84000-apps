import type { McpToolDefinition } from './types';

export type ToolCallPropertyValue = string | boolean;

export interface ToolCall {
  toolName: string;
  arguments: Record<string, unknown>;
  result: unknown;
}

/**
 * Arguments whose value is a work identifier, and the property each is sent
 * as. The value must also look like an identifier: other values may hold
 * translation text or tokens.
 */
const IDENTIFIER_ARGS: Record<string, { property: string; pattern: RegExp }> = {
  workUuid: { property: 'work_uuid', pattern: /^[0-9a-f-]{32,36}$/i },
  // The shape of a catalogue number: toh345, Toh 1069-1073, toh539a.
  toh: {
    property: 'toh',
    pattern: /^toh\s?\d{1,5}[a-z]{0,2}(?:[-–]\d{1,5}[a-z]{0,2})?$/i,
  },
};

/**
 * A status for a failed result, which never repeats the error text: tools
 * and the database echo what was sent into their messages. Only a JSON
 * error's `reason`, a fixed code, is used; anything else is `error`.
 */
const failureStatus = (result: unknown): string => {
  const content = (result as { content?: unknown } | null)?.content;
  const first = Array.isArray(content)
    ? (content.find((part) => part?.type === 'text') as
        | { text?: unknown }
        | undefined)
    : undefined;
  const text = typeof first?.text === 'string' ? first.text.trim() : '';
  if (!text.startsWith('{')) return 'error';
  try {
    const { reason } = JSON.parse(text) as { reason?: unknown };
    return typeof reason === 'string' && /^[\w.-]{1,64}$/.test(reason)
      ? reason
      : 'error';
  } catch {
    return 'error';
  }
};

/**
 * Builds the properties reported with each tool call, beyond the tool name,
 * duration and error flag analytics records itself:
 *
 * - `is_write`: the tool is annotated `readOnlyHint: false`.
 * - `dry_run`: the call's boolean `dryRun`, when it passed one.
 * - `work_uuid`, `toh`: the work named, when given in identifier form.
 * - `status`: for a failed result, its JSON `reason` code, else `error`.
 *
 * Never an argument's or result's text.
 */
export function toolCallProperties(
  tools: McpToolDefinition[],
): (call: ToolCall) => Record<string, ToolCallPropertyValue> {
  const writes = new Set(
    tools
      .filter((tool) => tool.annotations?.readOnlyHint === false)
      .map((tool) => tool.name),
  );
  return ({ toolName, arguments: given, result }) => {
    const properties: Record<string, ToolCallPropertyValue> = {
      is_write: writes.has(toolName),
    };
    if (typeof given['dryRun'] === 'boolean') {
      properties['dry_run'] = given['dryRun'];
    }
    for (const [key, { property, pattern }] of Object.entries(
      IDENTIFIER_ARGS,
    )) {
      const value = given[key];
      if (typeof value === 'string' && pattern.test(value)) {
        properties[property] = value;
      }
    }
    if ((result as { isError?: unknown } | null)?.isError === true) {
      properties['status'] = failureStatus(result);
    }
    return properties;
  };
}
