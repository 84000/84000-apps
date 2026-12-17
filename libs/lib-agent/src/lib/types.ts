import type {
  ToolCallback,
  PromptCallback,
} from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ZodRawShapeCompat } from '@modelcontextprotocol/sdk/server/zod-compat.js';
import type { ToolAnnotations } from '@modelcontextprotocol/sdk/types';

export interface McpToolDefinition<
  T extends ZodRawShapeCompat = ZodRawShapeCompat,
  U extends ZodRawShapeCompat = ZodRawShapeCompat,
> {
  name: string;
  description: string;
  inputSchema: T;
  /**
   * Refuse arguments the schema does not name, rather than dropping them, so
   * a key the tool must never take cannot be slipped in beside the others.
   */
  strictInput?: boolean;
  outputSchema?: U;
  annotations?: ToolAnnotations;
  /**
   * Passed through to the tool's `_meta` on `tools/list`, for protocol
   * extensions such as MCP Apps (`_meta.ui`).
   */
  _meta?: Record<string, unknown>;
  handler: ToolCallback<T>;
}

export interface McpPromptDefinition<
  Args extends ZodRawShapeCompat = ZodRawShapeCompat,
> {
  name: string;
  title?: string;
  description?: string;
  argsSchema?: Args;
  handler: PromptCallback<Args>;
}

/**
 * A static resource served on `resources/list` and `resources/read`, such as
 * an MCP App's `ui://` HTML.
 */
export interface McpResourceDefinition {
  name: string;
  uri: string;
  title?: string;
  description?: string;
  mimeType: string;
  /** The resource text, or a function producing it on each read. */
  text: string | (() => string | Promise<string>);
  /**
   * `_meta` on the content returned by `resources/read`, for protocol
   * extensions such as MCP Apps (`_meta.ui`).
   */
  _meta?: Record<string, unknown>;
}

export interface McpHandlerOptions {
  name?: string;
  version?: string;
  description?: string;
  /** The server's instructions, sent in the `initialize` result. */
  instructions?: string;
  tools: McpToolDefinition[];
  prompts?: McpPromptDefinition[];
  resources?: McpResourceDefinition[];
}
