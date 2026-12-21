import { instrument, type MCPAnalyticsOptions } from '@posthog/mcp';
import { getInstrumentationClient } from './server-client';

export type McpAnalyticsValue = string | number | boolean | string[] | null;

export interface McpAnalyticsSetup {
  /**
   * A stable, non-sensitive id for the caller, such as a user uuid; never an
   * email or a token. Omit for an unauthenticated caller: its events then
   * build no person profile.
   */
  distinctId?: string;
  /** Sent with every event, e.g. `{ server, role }`. Keep it free of user content. */
  properties?: Record<string, McpAnalyticsValue>;
  /**
   * Extra properties for one tool call, from the tool's name, its arguments
   * and its result. Must never return argument or result text: what it returns
   * is sent as is.
   */
  toolCallProperties?: (call: {
    toolName: string;
    arguments: Record<string, unknown>;
    result: unknown;
  }) => Record<string, McpAnalyticsValue> | null;
}

export interface McpAnalytics {
  /**
   * Resolves when the events captured so far have been sent or have failed,
   * or after `timeoutMs` (default 3s) if PostHog is slow. Never rejects. A
   * serverless function is frozen once its response is sent, so run this
   * after the response, e.g. inside `after()`.
   */
  flush: (timeoutMs?: number) => Promise<void>;
}

/** The events sent; any other (`$exception`, `$mcp_unknown_tool`, …) is dropped. */
const EVENTS = new Set([
  '$mcp_tool_call',
  '$mcp_initialize',
  '$mcp_tools_list',
  '$mcp_resources_list',
  '$mcp_resource_read',
]);

/**
 * The SDK's own properties that are sent: none holds what a caller sent or a
 * tool returned beyond argument names, the client's name and version, and
 * the names of registered tools. Any other `$mcp_` property is dropped, so a
 * new SDK default cannot leak argument values, results, error text, request
 * headers or a requested resource URI.
 */
const MCP_PROPERTIES = new Set([
  '$mcp_source',
  '$mcp_tool_name',
  '$mcp_is_error',
  '$mcp_duration_ms',
  '$mcp_error_type',
  '$mcp_error_status',
  '$mcp_session_source',
  '$mcp_server_name',
  '$mcp_server_version',
  '$mcp_server_build',
  '$mcp_client_name',
  '$mcp_client_version',
  '$mcp_client_capabilities',
  '$mcp_protocol_version',
  '$mcp_interface',
  '$mcp_tool_description',
  '$mcp_tool_category',
  '$mcp_listed_tool_names',
  '$mcp_input_keys',
]);

/**
 * How the MCP SDK is set up. Tools and their results may not change: no
 * parameter is injected (`context`, `conversation_id`, `llm_model`), and no
 * virtual tool is added. Nothing a caller sent or a tool returned is sent
 * on: argument names only, never values, results or error text.
 */
export const MCP_ANALYTICS_OPTIONS = {
  context: false,
  enableConversationId: false,
  captureModel: false,
  reportMissing: false,
  collectFeedback: false,
  captureParameters: false,
  captureResponses: false,
  captureErrorMessages: false,
  enableExceptionAutocapture: false,
} as const satisfies MCPAnalyticsOptions;

const keepApproved: NonNullable<MCPAnalyticsOptions['beforeSend']> = (
  event,
) => {
  if (!EVENTS.has(event.event)) return null;
  const properties = Object.fromEntries(
    Object.entries(event.properties ?? {}).filter(
      ([key]) => !key.startsWith('$mcp_') || MCP_PROPERTIES.has(key),
    ),
  );
  // On a tool call it is the registered tool's name; elsewhere it may be a
  // URI the caller asked for.
  if (event.event === '$mcp_tool_call') {
    const name = event.properties?.['$mcp_resource_name'];
    if (name !== undefined) properties['$mcp_resource_name'] = name;
  }
  return { ...event, properties };
};

const argumentsOf = (request: unknown): Record<string, unknown> => {
  const args = (request as { params?: { arguments?: unknown } } | undefined)
    ?.params?.arguments;
  return args && typeof args === 'object' && !Array.isArray(args)
    ? (args as Record<string, unknown>)
    : {};
};

const NOOP: McpAnalytics = { flush: async () => undefined };

/**
 * Reports an MCP server's traffic to PostHog's MCP Analytics with
 * `@posthog/mcp`: `$mcp_tool_call` for every tool call, plus `$mcp_initialize`,
 * `$mcp_tools_list` and resource events. Call it on the `McpServer` before it
 * connects, once per server.
 *
 * A stateless server's `initialize` response gains an `Mcp-Session-Id` header,
 * which the client replays so its requests share a session and client name.
 *
 * Does nothing when PostHog is not configured, and never throws: analytics
 * must never change or fail a request.
 */
export const instrumentMcpServer = (
  server: unknown,
  { distinctId, properties, toolCallProperties }: McpAnalyticsSetup = {},
): McpAnalytics => {
  try {
    const client = getInstrumentationClient();
    if (!client) return NOOP;
    const analytics = instrument(server, client, {
      ...MCP_ANALYTICS_OPTIONS,
      identify: distinctId ? { distinctId } : null,
      eventProperties: () => ({ ...properties }),
      resultProperties: toolCallProperties
        ? ({ toolName, result, request }) =>
            toolCallProperties({
              toolName,
              arguments: argumentsOf(request),
              result,
            })
        : undefined,
      beforeSend: keepApproved,
    });
    return {
      flush: async (timeoutMs = 3000) => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const timeout = new Promise<void>((resolve) => {
          timer = setTimeout(resolve, timeoutMs);
        });
        try {
          await Promise.race([
            analytics.flush().catch(() => undefined),
            timeout,
          ]);
        } finally {
          clearTimeout(timer);
        }
      },
    };
  } catch {
    return NOOP;
  }
};
