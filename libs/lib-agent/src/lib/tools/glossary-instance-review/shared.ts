import type { CallToolResult } from '@modelcontextprotocol/sdk/types';
import type {
  DataClient,
  TohokuCatalogEntry,
  UserPermission,
} from '@eightyfourthousand/data-access';
import { hasPermission, sessionToh } from '@eightyfourthousand/data-access';
import type { McpResourceDefinition } from '../../types';
import { jsonResult } from '../read/util';
import { MCP_APP_MIME_TYPE } from '../harness/shared';

/** The MCP App resource that renders the glossary-instance review. */
export const GLOSSARY_INSTANCE_REVIEW_RESOURCE_URI =
  'ui://glossary-instance-review/app.html';

/** Names of the glossary-instance review tools. */
export const GLOSSARY_INSTANCE_REVIEW_TOOL_NAMES = {
  open: 'open-glossary-instance-review',
  suggest: 'suggest-glossary-instances',
  read: 'read-glossary-instance-review',
  save: 'save-glossary-instance-review',
} as const;

/** `_meta` for the tools only the review app calls. */
export const GLOSSARY_INSTANCE_REVIEW_APP_TOOL_META = Object.freeze({
  ui: Object.freeze({
    resourceUri: GLOSSARY_INSTANCE_REVIEW_RESOURCE_URI,
    visibility: Object.freeze(['app'] as const),
  }),
});

/** Appended to the description of every tool only the review app calls. */
export const REVIEW_APP_ONLY_NOTE =
  'Called only by the glossary-instance review app; do not call it from chat.';

/** Why a review tool refused. */
export type ReviewFailureReason =
  | 'forbidden'
  | 'invalid'
  | 'missing'
  | 'conflict'
  | 'error';

/** A refusal as a tool result: JSON with `ok: false` and a `reason`. */
export const reviewFailure = (
  reason: ReviewFailureReason,
  message: string,
  extra: Record<string, unknown> = {},
): CallToolResult => ({
  ...jsonResult({ ok: false, reason, message, ...extra }),
  isError: true,
});

/** `null` when the account holds `permission`, else the refusal. */
export async function authorizeReviewTool(
  client: DataClient,
  permission: UserPermission,
): Promise<CallToolResult | null> {
  if (await hasPermission({ client, permission })) return null;
  return reviewFailure(
    'forbidden',
    `This tool requires the ${permission} permission on the current account.`,
  );
}

/** The normalized toh, or the refusal for one that is not a Tohoku number. */
export const reviewToh = (
  input: string,
): { toh: TohokuCatalogEntry } | { refused: CallToolResult } => {
  const toh = sessionToh(input);
  return toh
    ? { toh }
    : {
        refused: reviewFailure('invalid', `"${input}" is not a Tohoku number.`),
      };
};

/** The review app, as the `ui://` resource its tools link to. */
export function createGlossaryInstanceReviewResource(
  html: string,
): McpResourceDefinition {
  return {
    name: 'glossary-instance-review',
    uri: GLOSSARY_INSTANCE_REVIEW_RESOURCE_URI,
    title: 'Glossary instance review',
    description: "Review a work's glossary-instance links and decide each.",
    mimeType: MCP_APP_MIME_TYPE,
    text: html,
    _meta: { ui: { prefersBorder: true } },
  };
}
