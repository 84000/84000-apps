import { z } from 'zod';
import type { DataClient } from '@eightyfourthousand/data-access';
import { glossaryInstanceReviewCounts } from '@eightyfourthousand/data-access/ops';
import type { McpToolDefinition } from '../../types';
import { jsonResult } from '../read/util';
import { loadReview } from './load';
import {
  GLOSSARY_INSTANCE_REVIEW_RESOURCE_URI,
  GLOSSARY_INSTANCE_REVIEW_TOOL_NAMES,
  authorizeReviewTool,
  reviewToh,
} from './shared';

/**
 * Model-visible and app-callable. Sets the legacy `ui/resourceUri` key too,
 * as ext-apps `registerAppTool` does.
 */
const OPEN_REVIEW_TOOL_META = Object.freeze({
  ui: Object.freeze({
    resourceUri: GLOSSARY_INSTANCE_REVIEW_RESOURCE_URI,
    visibility: Object.freeze(['model', 'app'] as const),
  }),
  'ui/resourceUri': GLOSSARY_INSTANCE_REVIEW_RESOURCE_URI,
});

const NOTE = `Only the editor decides, in the app; you may propose with ${GLOSSARY_INSTANCE_REVIEW_TOOL_NAMES.suggest}, which the app shows beside each row. The app reports changed counts after each save when the client supports it. If the user says nothing appeared, the client does not display MCP Apps: suggest opening it from Claude Desktop or Cowork.`;

/**
 * Model-visible tool opening the glossary-instance review app on a work.
 * Requires `editor.read`. Returns `{ toh, revision, counts, message }`:
 * counts only, never row text, which the app reads itself.
 */
export function createOpenGlossaryInstanceReviewTool(
  client: DataClient,
): McpToolDefinition {
  return {
    name: GLOSSARY_INSTANCE_REVIEW_TOOL_NAMES.open,
    description:
      "Open the glossary-instance review, an interactive UI shown to the user in the conversation, on a work's saved review document. " +
      'The editor keeps, removes or moves each glossary link there; nothing is written to the work until they decide. ' +
      'Returns counts only: rows, decided and undecided, decisions by action, suggestions, and each view. Requires editor.read.',
    inputSchema: {
      toh: z.string().describe('Tohoku number of the work, e.g. "toh60".'),
    },
    annotations: {
      title: 'Open Glossary Instance Review',
      readOnlyHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
    _meta: OPEN_REVIEW_TOOL_META,
    handler: async (args) => {
      const refused = await authorizeReviewTool(client, 'editor.read');
      if (refused) return refused;
      const resolved = reviewToh((args as { toh: string }).toh);
      if ('refused' in resolved) return resolved.refused;
      const { toh } = resolved;

      const loaded = await loadReview(client, toh);
      if ('refused' in loaded) return loaded.refused;
      const counts = glossaryInstanceReviewCounts(loaded.review);
      return jsonResult({
        toh,
        revision: loaded.review.revision,
        counts,
        message: `The glossary-instance review of ${toh} is open for the user: ${counts.rows} rows, ${counts.decided} decided, ${counts.undecided} not yet decided. ${NOTE}`,
      });
    },
  };
}
