import type {
  ToolCallback,
  PromptCallback,
} from '@modelcontextprotocol/sdk/server/mcp.js';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ZodRawShapeCompat } from '@modelcontextprotocol/sdk/server/zod-compat.js';
import type { ToolAnnotations } from '@modelcontextprotocol/sdk/types';

export interface McpToolDefinition<
  T extends ZodRawShapeCompat = ZodRawShapeCompat,
  U extends ZodRawShapeCompat = ZodRawShapeCompat,
> {
  name: string;
  description: string;
  inputSchema: T;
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
  /**
   * Called with each request's server once its tools, prompts and resources
   * are registered, before it connects, e.g. to attach analytics.
   */
  onServer?: (server: McpServer) => void;
}
