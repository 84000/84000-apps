import { z } from 'zod';
import type { DataClient } from '@eightyfourthousand/data-access';
import { sessionToh } from '@eightyfourthousand/data-access';
import type { McpToolDefinition } from '../../types';
import { jsonResult } from '../read/util';
import { loadReview, storeReview } from './load';
import { checkGlossaryInstanceReview } from './schema';
import {
  GLOSSARY_INSTANCE_REVIEW_APP_TOOL_META,
  GLOSSARY_INSTANCE_REVIEW_TOOL_NAMES,
  REVIEW_APP_ONLY_NOTE,
  authorizeReviewTool,
  reviewFailure,
  reviewToh,
} from './shared';

const tohSchema = z
  .string()
  .describe('Tohoku number of the work, e.g. "toh60".');

/**
 * App-only: returns a work's review document whole, as `{ document }`.
 * Requires `editor.read`.
 */
export function createReadGlossaryInstanceReviewTool(
  client: DataClient,
): McpToolDefinition {
  return {
    name: GLOSSARY_INSTANCE_REVIEW_TOOL_NAMES.read,
    description: `Read a work's glossary-instance review document whole. ${REVIEW_APP_ONLY_NOTE}`,
    inputSchema: { toh: tohSchema },
    annotations: {
      title: 'Read Glossary Instance Review',
      readOnlyHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
    _meta: GLOSSARY_INSTANCE_REVIEW_APP_TOOL_META,
    handler: async (args) => {
      const refused = await authorizeReviewTool(client, 'editor.read');
      if (refused) return refused;
      const resolved = reviewToh((args as { toh: string }).toh);
      if ('refused' in resolved) return resolved.refused;

      const loaded = await loadReview(client, resolved.toh);
      if ('refused' in loaded) return loaded.refused;
      return jsonResult({ document: loaded.review });
    },
  };
}

/**
 * App-only: stores the editor's review document as the next revision when
 * `revision` is the one stored, returning `{ revision }`; a stale revision
 * is refused as a `conflict` naming the stored one, storing nothing.
 * Requires `editor.edit`.
 */
export function createSaveGlossaryInstanceReviewTool(
  client: DataClient,
): McpToolDefinition {
  return {
    name: GLOSSARY_INSTANCE_REVIEW_TOOL_NAMES.save,
    description: `Save the editor's glossary-instance review document, naming the revision it was read at. ${REVIEW_APP_ONLY_NOTE}`,
    inputSchema: {
      toh: tohSchema,
      revision: z
        .number()
        .int()
        .nonnegative()
        .describe('The revision the document was read at.'),
      document: z
        .record(z.string(), z.unknown())
        .describe('The whole review document.'),
    },
    annotations: {
      title: 'Save Glossary Instance Review',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    _meta: GLOSSARY_INSTANCE_REVIEW_APP_TOOL_META,
    handler: async (args) => {
      const {
        toh: requested,
        revision,
        document,
      } = args as {
        toh: string;
        revision: number;
        document: Record<string, unknown>;
      };
      const refused = await authorizeReviewTool(client, 'editor.edit');
      if (refused) return refused;
      const resolved = reviewToh(requested);
      if ('refused' in resolved) return resolved.refused;
      const { toh } = resolved;

      const checked = checkGlossaryInstanceReview(document);
      if ('problems' in checked) {
        return reviewFailure(
          'invalid',
          'The document is not a valid review document; nothing was saved.',
          { problems: checked.problems },
        );
      }
      if (sessionToh(checked.review.work.toh) !== toh) {
        return reviewFailure(
          'invalid',
          `The document is the review of ${checked.review.work.toh}, not ${toh}; nothing was saved.`,
        );
      }
      return storeReview(client, toh, revision, checked.review);
    },
  };
}
