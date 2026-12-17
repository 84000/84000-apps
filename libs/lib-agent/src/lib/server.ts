import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import type { McpHandlerOptions } from './types';

/**
 * The largest request body read: the hosting platform's own limit, so the
 * transport refuses nothing the platform would deliver.
 */
const MAX_REQUEST_BODY_BYTES = 4_500_000;

export function createMcpHandler(options: McpHandlerOptions) {
  const {
    name = '84000-mcp',
    version = '2026.12.11',
    description,
    instructions,
    tools,
    prompts = [],
    resources = [],
  } = options;

  function buildServer(): McpServer {
    const server = new McpServer(
      { name, version, description },
      { instructions },
    );

    for (const tool of tools) {
      const {
        name,
        description,
        inputSchema,
        outputSchema,
        annotations,
        _meta,
        handler,
        strictInput,
      } = tool;
      server.registerTool(
        name,
        {
          description,
          // The SDK takes an object schema as readily as a shape; the cast
          // keeps the handler typed against the shape it was written for.
          inputSchema: strictInput
            ? (z.strictObject(
                inputSchema as z.ZodRawShape,
              ) as unknown as typeof inputSchema)
            : inputSchema,
          outputSchema,
          annotations,
          _meta,
        },
        handler,
      );
    }

    for (const prompt of prompts) {
      const { name, title, description, argsSchema, handler } = prompt;
      server.registerPrompt(name, { title, description, argsSchema }, handler);
    }

    for (const resource of resources) {
      const { name, uri, title, description, mimeType, text, _meta } = resource;
      server.registerResource(
        name,
        uri,
        { title, description, mimeType },
        async () => ({
          contents: [
            {
              uri,
              mimeType,
              text: typeof text === 'function' ? await text() : text,
              ...(_meta && { _meta }),
            },
          ],
        }),
      );
    }

    if (tools.length === 0 && prompts.length === 0 && resources.length === 0) {
      const placeholder = server.registerTool(
        '_init',
        { description: 'placeholder' },
        async () => ({
          content: [],
        }),
      );
      placeholder.remove();
    }

    return server;
  }

  async function GET(): Promise<Response> {
    return new Response('Method not allowed', { status: 405 });
  }

  async function POST(req: Request): Promise<Response> {
    try {
      const transport = new WebStandardStreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
        maxRequestBodySize: MAX_REQUEST_BODY_BYTES,
      });

      const server = buildServer();
      await server.connect(transport);

      return await transport.handleRequest(req);
    } catch (error) {
      console.error('MCP request failed:', error);
      return new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          error: { code: -32603, message: 'Internal server error' },
          id: null,
        }),
        {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        },
      );
    }
  }

  async function DELETE(): Promise<Response> {
    return new Response('Method not allowed', { status: 405 });
  }

  return { GET, POST, DELETE };
}
