/**
 * @jest-environment node
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { PostHog } from 'posthog-node';
import { z } from 'zod';
import { instrumentMcpServer, type McpAnalyticsSetup } from './mcp-analytics';
import { getInstrumentationClient } from './server-client';

jest.mock('./server-client', () => ({
  getInstrumentationClient: jest.fn(),
}));

const mockedClient = jest.mocked(getInstrumentationClient);

const UUID = '3f0c1c52-8a55-4a0e-9d57-5b0a6d3c9f11';
const SECRET_ARG = 'the translation text a caller sent';
const SECRET_RESULT = 'the passage text a tool returned';
const SECRET_ERROR = 'database rejected the translation text';

type Captured = Parameters<PostHog['capture']>[0];

const clients: PostHog[] = [];

/** A real client that sends nothing, with every capture recorded. */
const fakeClient = (fetch: jest.Mock = jest.fn()) => {
  fetch.mockResolvedValue({ status: 200, text: async () => '{}' });
  const client = new PostHog('phc_test', {
    host: 'http://posthog.test',
    flushAt: 1,
    flushInterval: 0,
    fetchRetryCount: 0,
    requestTimeout: 100,
    fetch,
  });
  clients.push(client);
  const captured: Captured[] = [];
  const capture = client.capture.bind(client);
  jest.spyOn(client, 'capture').mockImplementation((event) => {
    captured.push(event);
    capture(event);
  });
  return { client, captured, fetch };
};

/** A server with a read tool, a failing write tool and a throwing tool. */
const buildServer = () => {
  const server = new McpServer({ name: 'test-mcp', version: '1.0.0' });
  server.registerTool(
    'read-thing',
    {
      description: 'Reads a thing',
      inputSchema: { workUuid: z.string(), text: z.string().optional() },
      annotations: { readOnlyHint: true },
    },
    async () => ({ content: [{ type: 'text', text: SECRET_RESULT }] }),
  );
  server.registerTool(
    'write-thing',
    {
      description: 'Writes a thing',
      inputSchema: { toh: z.string(), dryRun: z.boolean().optional() },
      annotations: { readOnlyHint: false },
    },
    async () => ({
      isError: true,
      content: [
        {
          type: 'text',
          text: JSON.stringify({ reason: 'conflict', message: SECRET_ERROR }),
        },
      ],
    }),
  );
  server.registerTool(
    'throw-thing',
    { description: 'Throws', inputSchema: { text: z.string() } },
    async () => {
      throw new Error(SECRET_ERROR);
    },
  );
  server.registerResource(
    'app',
    'ui://test/app.html',
    { mimeType: 'text/html' },
    async () => ({
      contents: [{ uri: 'ui://test/app.html', text: SECRET_RESULT }],
    }),
  );
  return server;
};

let nextId = 1;

const post = async (
  server: McpServer,
  method: string,
  params: Record<string, unknown> = {},
  headers: Record<string, string> = {},
) => {
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  const res = await transport.handleRequest(
    new Request('http://localhost/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        ...headers,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method, params }),
    }),
  );
  const body = (await res.json()) as { result?: unknown };
  await server.close();
  return { result: body.result, headers: res.headers };
};

const rpc = async (...args: Parameters<typeof post>) =>
  (await post(...args)).result;

const callTool = (
  server: McpServer,
  name: string,
  args: Record<string, unknown>,
) => rpc(server, 'tools/call', { name, arguments: args });

const SETUP: McpAnalyticsSetup = {
  distinctId: 'user-uuid',
  properties: { server: 'studio', role: 'editor' },
  toolCallProperties: ({ toolName, arguments: args }) => ({
    tool_seen: toolName,
    ...(typeof args['workUuid'] === 'string' && {
      work_uuid: args['workUuid'],
    }),
  }),
};

/** An instrumented server, flushed after each call so captures are recorded. */
const instrumented = (setup: McpAnalyticsSetup = SETUP) => {
  const fake = fakeClient();
  mockedClient.mockReturnValue(fake.client);
  const server = buildServer();
  const analytics = instrumentMcpServer(server, setup);
  return { ...fake, server, analytics };
};

const toolCalls = (captured: Captured[]) =>
  captured.filter((event) => event.event === '$mcp_tool_call');

describe('instrumentMcpServer', () => {
  afterEach(async () => {
    jest.restoreAllMocks();
    await Promise.allSettled(
      clients.splice(0).map((client) => client.shutdown(200)),
    );
  });

  it('changes nothing a client sees: tool schemas and results', async () => {
    const plain = buildServer();
    const { server } = instrumented();

    expect(await rpc(server, 'tools/list')).toEqual(
      await rpc(plain, 'tools/list'),
    );
    for (const [name, args] of [
      ['read-thing', { workUuid: UUID, text: SECRET_ARG }],
      ['write-thing', { toh: 'toh1' }],
      ['throw-thing', { text: SECRET_ARG }],
    ] as const) {
      expect(await callTool(server, name, args)).toEqual(
        await callTool(plain, name, args),
      );
    }
  });

  it('captures a $mcp_tool_call for the MCP Analytics product', async () => {
    const { server, analytics, captured } = instrumented();

    await callTool(server, 'read-thing', { workUuid: UUID, text: SECRET_ARG });
    await analytics.flush();

    const [call] = toolCalls(captured);
    expect(call).toBeDefined();
    expect(call.distinctId).toBe('user-uuid');
    expect(call.properties).toMatchObject({
      $mcp_source: 'posthog_mcp_analytics',
      $mcp_tool_name: 'read-thing',
      $mcp_is_error: false,
      $mcp_server_name: 'test-mcp',
      server: 'studio',
      role: 'editor',
      tool_seen: 'read-thing',
      work_uuid: UUID,
    });
    expect(typeof call.properties?.['$mcp_duration_ms']).toBe('number');
    expect(call.properties?.['$session_id']).toEqual(expect.any(String));
    expect(call.properties?.['$session_id']).not.toBe('');
  });

  it('sends no argument values, results or error text, and no $exception', async () => {
    const { server, analytics, captured } = instrumented();

    await rpc(server, 'tools/list');
    await callTool(server, 'read-thing', { workUuid: UUID, text: SECRET_ARG });
    await callTool(server, 'write-thing', { toh: 'toh1' });
    await callTool(server, 'throw-thing', { text: SECRET_ARG });
    await analytics.flush();

    expect(toolCalls(captured)).toHaveLength(3);
    expect(captured.map((event) => event.event)).not.toContain('$exception');
    const sent = JSON.stringify(captured);
    for (const secret of [SECRET_ARG, SECRET_RESULT, SECRET_ERROR]) {
      expect(sent).not.toContain(secret);
    }
    for (const event of captured) {
      expect(event.properties).not.toHaveProperty('$mcp_parameters');
      expect(event.properties).not.toHaveProperty('$mcp_response');
      expect(event.properties).not.toHaveProperty('$mcp_error_message');
      expect(event.properties).not.toHaveProperty('$mcp_intent');
    }
    const failed = toolCalls(captured).filter(
      (event) => event.properties?.['$mcp_is_error'] === true,
    );
    expect(failed.map((event) => event.properties?.['$mcp_tool_name'])).toEqual(
      ['write-thing', 'throw-thing'],
    );
  });

  it('sends no caller-chosen names, URIs or request headers', async () => {
    const { server, analytics, captured } = instrumented();
    const secret = 'secret-filename-of-a-private-draft';
    const headers = {
      'User-Agent': `agent ${secret}`,
      'x-anthropic-client': `client ${secret}`,
    };

    await rpc(
      server,
      'initialize',
      {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'test-client', version: '1.0.0' },
      },
      headers,
    );
    await rpc(server, 'tools/call', { name: secret, arguments: {} }, headers);
    await rpc(server, 'resources/read', { uri: `file:///${secret}` }, headers);
    await rpc(server, 'resources/read', { uri: 'ui://test/app.html' }, headers);
    await analytics.flush();

    expect(captured.length).toBeGreaterThan(0);
    expect(JSON.stringify(captured)).not.toContain(secret);
    expect(JSON.stringify(captured)).not.toContain(SECRET_RESULT);
    expect(captured.map((event) => event.event)).not.toContain(
      '$mcp_unknown_tool',
    );
  });

  it("groups a client's requests, each on its own server, into one session", async () => {
    const { client, captured } = fakeClient();
    mockedClient.mockReturnValue(client);
    const send = async (
      method: string,
      params: Record<string, unknown>,
      headers?: Record<string, string>,
    ) => {
      const server = buildServer();
      const analytics = instrumentMcpServer(server, SETUP);
      const res = await post(server, method, params, headers);
      await analytics.flush();
      return res;
    };
    const read = { name: 'read-thing', arguments: { workUuid: UUID } };

    const { headers } = await send('initialize', {
      protocolVersion: '2025-11-25',
      capabilities: {},
      clientInfo: { name: 'test-client', version: '1.2.3' },
    });
    const sessionId = headers.get('mcp-session-id');
    expect(sessionId).toBeTruthy();
    await send('tools/call', read, { 'Mcp-Session-Id': sessionId ?? '' });
    await send('tools/call', read, { 'Mcp-Session-Id': sessionId ?? '' });
    await send('tools/call', read);

    const [first, second, other] = toolCalls(captured).map(
      (event) => event.properties,
    );
    expect(first).toMatchObject({
      $mcp_client_name: 'test-client',
      $mcp_client_version: '1.2.3',
    });
    expect(first?.['$session_id']).toBeTruthy();
    expect(second?.['$session_id']).toBe(first?.['$session_id']);
    expect(other?.['$session_id']).not.toBe(first?.['$session_id']);
  });

  it('builds no person profile for an anonymous caller', async () => {
    const { server, analytics, captured } = instrumented({
      ...SETUP,
      distinctId: undefined,
    });

    await callTool(server, 'read-thing', { workUuid: UUID });
    await analytics.flush();

    const [call] = toolCalls(captured);
    expect(call.distinctId).not.toBe('user-uuid');
    expect(call.properties?.['$process_person_profile']).toBe(false);
  });

  it('sends what was captured when flushed', async () => {
    const { server, analytics, fetch } = instrumented();

    await callTool(server, 'read-thing', { workUuid: UUID });
    await analytics.flush();

    expect(fetch).toHaveBeenCalled();
  });

  it('does nothing when PostHog is not configured', async () => {
    mockedClient.mockReturnValue(undefined);
    const plain = buildServer();
    const server = buildServer();
    const analytics = instrumentMcpServer(server, SETUP);

    expect(await callTool(server, 'read-thing', { workUuid: UUID })).toEqual(
      await callTool(plain, 'read-thing', { workUuid: UUID }),
    );
    await expect(analytics.flush()).resolves.toBeUndefined();
  });

  it('never fails a call or a flush when PostHog is down', async () => {
    const { server, analytics, fetch } = instrumented();
    fetch.mockRejectedValue(new Error('PostHog is down'));

    const result = await callTool(server, 'read-thing', { workUuid: UUID });

    expect(result).toEqual({
      content: [{ type: 'text', text: SECRET_RESULT }],
    });
    await expect(analytics.flush(50)).resolves.toBeUndefined();
  });

  it('stops waiting on a slow PostHog after the timeout', async () => {
    const { server, analytics, fetch } = instrumented();
    fetch.mockReturnValue(new Promise(() => undefined));

    await callTool(server, 'read-thing', { workUuid: UUID });
    const started = Date.now();
    await analytics.flush(50);

    expect(Date.now() - started).toBeLessThan(1000);
  });
});
