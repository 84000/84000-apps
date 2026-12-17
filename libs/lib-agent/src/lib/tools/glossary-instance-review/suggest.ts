import { z } from 'zod';
import type { DataClient } from '@eightyfourthousand/data-access';
import type {
  GlossaryInstanceReviewAction,
  GlossaryInstanceReviewRow,
  GlossaryInstanceReviewSuggestion,
} from '@eightyfourthousand/data-access/ops';
import type { McpToolDefinition } from '../../types';
import { loadReview, storeReview } from './load';
import { reviewActionSchema } from './schema';
import {
  GLOSSARY_INSTANCE_REVIEW_TOOL_NAMES,
  authorizeReviewTool,
  reviewFailure,
  reviewToh,
} from './shared';

// Strict objects, here and in the server for the top level: the tool takes
// suggestions only, so an argument carrying anything else is refused whole.
const suggestionSchema = z.strictObject({
  id: z
    .string()
    .describe('The row id, `<passage uuid>:<start>:<end>:<entry uuid>`.'),
  action: reviewActionSchema.describe(
    'What you propose: keep the link, remove it, or move it to another entry.',
  ),
  reason: z
    .string()
    .max(500)
    .describe('Why, in a short phrase the editor reads beside the row.'),
  entry: z
    .string()
    .optional()
    .describe('For a move: the uuid of the entry the link should cite.'),
});

type SuggestionInput = {
  id: string;
  action: GlossaryInstanceReviewAction;
  reason: string;
  entry?: string;
};

/**
 * Model-visible tool setting the agent's suggestions on review rows by id.
 * It takes no decision or note and changes none: only the editor decides.
 * Requires `editor.edit`, since it stores the document's next revision.
 */
export function createSuggestGlossaryInstancesTool(
  client: DataClient,
): McpToolDefinition {
  return {
    name: GLOSSARY_INSTANCE_REVIEW_TOOL_NAMES.suggest,
    description:
      "Propose keep, remove or move for rows of a work's glossary-instance review, each with a short reason. " +
      'The review app shows each suggestion beside its row; it is never applied, and only the editor decides. ' +
      "A suggestion replaces the row's earlier one. Unknown row ids refuse the whole call. Requires editor.edit.",
    inputSchema: {
      toh: z.string().describe('Tohoku number of the work, e.g. "toh60".'),
      revision: z
        .number()
        .int()
        .nonnegative()
        .optional()
        .describe(
          'The revision you read; a different stored revision refuses the call.',
        ),
      suggestions: z.array(suggestionSchema).min(1),
    },
    strictInput: true,
    annotations: {
      title: 'Suggest Glossary Instances',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    handler: async (args) => {
      const {
        toh: requested,
        revision,
        suggestions,
      } = args as {
        toh: string;
        revision?: number;
        suggestions: SuggestionInput[];
      };
      const refused = await authorizeReviewTool(client, 'editor.edit');
      if (refused) return refused;
      const resolved = reviewToh(requested);
      if ('refused' in resolved) return resolved.refused;
      const { toh } = resolved;

      const loaded = await loadReview(client, toh);
      if ('refused' in loaded) return loaded.refused;
      const { review } = loaded;
      if (revision !== undefined && revision !== review.revision) {
        return reviewFailure(
          'conflict',
          `The review of ${toh} is at revision ${review.revision}, not ${revision}; nothing was saved.`,
          { revision: review.revision },
        );
      }

      const rows = new Set(review.rows.map((r) => r.id));
      const entries = new Set(review.entries.map((e) => e.uuid));
      const byId = new Map<string, GlossaryInstanceReviewSuggestion>();
      const problems: string[] = [];
      for (const s of suggestions) {
        if (!rows.has(s.id)) problems.push(`no row ${s.id}`);
        else if (byId.has(s.id)) problems.push(`row ${s.id} appears twice`);
        if (s.action === 'move' && !entries.has(s.entry ?? '')) {
          problems.push(`row ${s.id}: a move needs the uuid of an entry`);
        }
        byId.set(s.id, {
          action: s.action,
          ...(s.action === 'move' ? { entry: s.entry } : {}),
          reason: s.reason,
        });
      }
      if (problems.length) {
        return reviewFailure(
          'invalid',
          'Some suggestions do not fit the review; nothing was saved.',
          { problems: problems.slice(0, 20) },
        );
      }

      const suggested = review.rows.map(
        (row): GlossaryInstanceReviewRow =>
          byId.has(row.id) ? { ...row, suggestion: byId.get(row.id) } : row,
      );
      return storeReview(client, toh, review.revision, {
        ...review,
        rows: suggested,
      });
    },
  };
}
