import { z } from 'zod';
import type {
  DataClient,
  Stage2VerdictInput,
} from '@eightyfourthousand/data-access';
import {
  STAGE2_VERDICTS,
  STAGE2_VERDICT_REASON_LIMIT,
  hasPermission,
  recordStage2Verdicts,
  sessionToh,
} from '@eightyfourthousand/data-access';
import type { McpToolDefinition } from '../../types';
import { jsonResult, errorResult } from '../read/util';

/** The most verdicts one call may record. */
const MAX_VERDICTS = 200;

const inputSchema = {
  toh: z.string().describe('Tohoku number of the work, e.g. "toh345".'),
  findingsIndex: z
    .string()
    .optional()
    .describe(
      'The findings index the verdicts are on, e.g. "toh345_stage2_findings.md". Needed only when the work has more than one.',
    ),
  verdicts: z
    .array(
      z.object({
        section: z
          .string()
          .describe(
            'The finding\'s Section as in the index, e.g. "Translation".',
          ),
        item: z
          .number()
          .int()
          .positive()
          .describe("The finding's Item number within its section."),
        verdict: z.enum(STAGE2_VERDICTS),
        reason: z
          .string()
          .optional()
          .describe(
            `The editor's reason in their own words, at most ${STAGE2_VERDICT_REASON_LIMIT} characters. Omit when they gave none.`,
          ),
      }),
    )
    .min(1)
    .max(MAX_VERDICTS)
    .describe('The editor\'s verdicts, e.g. "Translation 14 rejected".'),
};

/**
 * Records an editor's verdicts on Stage 2 findings. Requires `harness.edit`.
 *
 * The verdicts file is written here rather than uploaded so that each
 * verdict's time, user, index revision, category and confidence come from the
 * server and the saved index, not from the agent.
 */
export function createRecordStage2VerdictsTool(
  client: DataClient,
  userId: string,
): McpToolDefinition {
  return {
    name: 'record-stage2-verdicts',
    description:
      "Record an editor's verdict (accepted, rejected or modified, with an optional reason) on findings of a work's saved Stage 2 review, named by section and item number as in the findings index. Verdicts are kept across sessions in a file beside the index; a new verdict on the same finding replaces the old one, which stays in the archive. A finding the current index doesn't have is refused and nothing is saved. Read verdicts back with read-session-documents and `verdicts: true`.",
    inputSchema,
    annotations: {
      title: 'Record Stage 2 Verdicts',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    handler: async (args) => {
      const {
        toh: requestedToh,
        findingsIndex,
        verdicts,
      } = args as {
        toh: string;
        findingsIndex?: string;
        verdicts: Stage2VerdictInput[];
      };

      const allowed = await hasPermission({
        client,
        permission: 'harness.edit',
      });
      if (!allowed) {
        return errorResult(
          'This tool requires the harness.edit permission on the current account.',
        );
      }

      const toh = sessionToh(requestedToh);
      if (!toh) {
        return errorResult(
          `"${requestedToh}" is not a Tohoku number, so it names no session folder.`,
        );
      }

      const { recorded, error } = await recordStage2Verdicts({
        client,
        toh,
        findingsIndex,
        verdicts,
        userUuid: userId,
      });
      if (!recorded) {
        return errorResult(error ?? 'Could not record the verdicts.');
      }
      return jsonResult(recorded);
    },
  };
}
