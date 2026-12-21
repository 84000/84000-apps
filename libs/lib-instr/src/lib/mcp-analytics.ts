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

/**
 * Properties the SDK can fill with what a caller sent or a tool returned:
 * argument values, results, error text and the agent's stated intent. The
 * options below already keep them off; dropping them again here means an SDK
 * default that changes cannot leak them.
 */
const CONTENT_PROPERTIES = [
  '$mcp_parameters',
  '$mcp_response',
  '$mcp_error_message',
  '$mcp_intent',
  '$mcp_input_requests',
  '$exception_list',
];

/**
 * How the MCP SDK is set up. Nothing a client sees may change: no parameter
 * is injected into any tool (`context`, `conversation_id`, `llm_model`), and
 * no virtual tool is added. Nothing a caller sent or a tool returned is sent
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

const stripContent: NonNullable<MCPAnalyticsOptions['beforeSend']> = (
  event,
) => {
  if (event.event === '$exception') return null;
  const properties = { ...event.properties };
  for (const key of CONTENT_PROPERTIES) delete properties[key];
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
      beforeSend: stripContent,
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
