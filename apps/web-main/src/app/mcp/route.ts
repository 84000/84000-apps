import { after } from 'next/server';
import {
  MCP_CORS_HEADERS,
  corsPreflightResponse,
  createComparisonResource,
  createComparisonTools,
  createCommentReadTools,
  createCommentWriteTools,
  createDictionaryTools,
  createFeedbackTools,
  createMcpHandler,
  createHarnessTools,
  createOpenPolicyEditorTool,
  createProfileTools,
  createPolicyEditorResource,
  createReadTools,
  createSessionTools,
  createSnapshotTools,
  createWriteTools,
  hasRole,
  linearFeedbackConfigFromEnv,
  studioInstructions,
  validateBearerToken,
  withCorsHeaders,
  toolCallProperties,
} from '@eightyfourthousand/lib-agent';
import {
  instrumentMcpServer,
  type McpAnalytics,
} from '@eightyfourthousand/lib-instr/ssr';
// The apps' build output, generated HTML strings, not their source; `build` and
// `dev` depend on each app's `build` to generate them. `dev` builds them once
// and does not watch them: rerun the app's build (e.g.
// `nx run policy-editor-mcp-app:build`) after editing it.
// eslint-disable-next-line @nx/enforce-module-boundaries
import { COMPARISON_APP_HTML } from '@eightyfourthousand/comparison-mcp-app/html';
// eslint-disable-next-line @nx/enforce-module-boundaries
import { POLICY_EDITOR_APP_HTML } from '@eightyfourthousand/policy-editor-mcp-app/html';
import { dictionarySource } from './dictionaries';
import { etextsSnapshotSource } from './etexts-snapshots';
import { snapshotBundleSource } from './snapshot-bundles';
import { workSnapshotSource } from './work-snapshots';

/**
 * Explicit rather than the plan default: a tool call may wait on an inline work
 * snapshot generation in api-graphql, then download and unpack the archive.
 */
export const maxDuration = 300;

const description =
  'Authenticated access to the 84000 translation studio — reading, glossary, bibliography, and entity tools scoped to the current user.';

/**
 * Runs `flush` once the response is sent, so the function stays alive until
 * the events have left without the caller waiting on them. Outside a request
 * scope `after` throws; the flush then just runs unawaited.
 */
function flushAfterResponse(flush: () => Promise<void>) {
  try {
    after(flush);
  } catch {
    void flush();
  }
}

export async function OPTIONS() {
  return corsPreflightResponse();
}

export async function GET() {
  return new Response('Method not allowed', {
    status: 405,
    headers: MCP_CORS_HEADERS,
  });
}

export async function POST(req: Request) {
  const auth = await validateBearerToken(req);
  if (!auth.ok) {
    return auth.response;
  }

  // Read tools are always available. Write tools are listed only for editor+
  // roles; each write handler still performs its own `hasPermission` check as
  // the authoritative gate.
  //
  // Policy, session, feedback and profile tools are listed for everyone, because their audience
  // does not follow the role hierarchy: translators author policy and drive the
  // sessions, and managers read policy though they rank below translators.
  // Their `harness.*` checks decide. `open-policy-editor` is listed with
  // them, and with the editor app's resource it links to. The profile tools
  // need no permission: they read and tag only the caller's own profile.
  //
  // The snapshot tools, over work drafts and the eTexts, are listed for
  // manager and above, the roles that hold `editor.read`; api-graphql checks
  // the permission on every call, with the caller's own token. One source per
  // request, shared by every tool group that reads snapshots; the layer bundles
  // ride the same gate and are checked per layer.
  //
  // The comparison view, its open tool and its app-only folio read, ride
  // the same gate: the roles that work on translations with an agent. So do the
  // dictionary tools, which api-graphql also checks on every call.
  const authorization = req.headers.get('authorization') ?? '';
  const canReadDraft = hasRole(auth.role, 'manager');
  const snapshots = canReadDraft
    ? workSnapshotSource(authorization, req.signal)
    : null;
  const tools = [
    // The studio serves the draft, so its translation search does too.
    ...createReadTools(auth.client, {
      searchTranslationSource: 'draft',
      glossaryInstancesSource: 'draft',
    }),
    ...(canReadDraft ? createCommentReadTools(auth.client) : []),
    ...(canReadDraft ? createComparisonTools(auth.client) : []),
    ...createHarnessTools(auth.client),
    createOpenPolicyEditorTool(auth.client),
    ...createSessionTools(auth.client, auth.userId),
    ...createFeedbackTools({
      client: auth.client,
      submitter: { userId: auth.userId, email: auth.email },
      linear: linearFeedbackConfigFromEnv(),
    }),
    ...createProfileTools(auth.client, auth.userId),
    ...(snapshots
      ? createSnapshotTools(
          snapshots,
          etextsSnapshotSource(authorization, req.signal),
          snapshotBundleSource(authorization, req.signal),
        )
      : []),
    ...(canReadDraft
      ? createDictionaryTools(dictionarySource(authorization, req.signal))
      : []),
    ...(hasRole(auth.role, 'editor')
      ? [
          ...createWriteTools(auth.client),
          ...createCommentWriteTools(auth.client, auth.userId),
        ]
      : []),
  ];
  // Report the request to PostHog's MCP Analytics, keyed by the user's uuid.
  // Analytics never alters a result or an error, and `after` below flushes
  // the events once the response is on its way.
  let analytics: McpAnalytics | undefined;
  const instrumentServer = (server: unknown) => {
    analytics = instrumentMcpServer(server, {
      distinctId: auth.userId,
      properties: {
        server: 'studio',
        role: auth.role,
        app: process.env.NEXT_PUBLIC_APPLICATION_NAME ?? null,
      },
      toolCallProperties: toolCallProperties(tools),
    });
  };
  const handler = createMcpHandler({
    description,
    instructions: studioInstructions,
    tools,
    resources: [
      createPolicyEditorResource(POLICY_EDITOR_APP_HTML),
      ...(canReadDraft ? [createComparisonResource(COMPARISON_APP_HTML)] : []),
    ],
    onServer: instrumentServer,
  });
  try {
    return withCorsHeaders(await handler.POST(req));
  } finally {
    flushAfterResponse(async () => analytics?.flush());
  }
}

export async function DELETE() {
  return new Response('Method not allowed', {
    status: 405,
    headers: MCP_CORS_HEADERS,
  });
}
