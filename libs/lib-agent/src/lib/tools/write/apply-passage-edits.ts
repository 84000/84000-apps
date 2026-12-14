import { z } from 'zod';
import type { DataClient, PassageEdit } from '@eightyfourthousand/data-access';
import {
  applyPassageEdits,
  hasPermission,
} from '@eightyfourthousand/data-access';
import type { McpToolDefinition } from '../../types';
import { jsonResult, errorResult } from '../read/util';

export const passageEditSchema = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('delete-text'),
    passageUuid: z.string().describe('Passage to edit.'),
    start: z
      .number()
      .int()
      .nonnegative()
      .describe('Inclusive offset into the stored content.'),
    end: z
      .number()
      .int()
      .nonnegative()
      .describe('Exclusive offset into the stored content.'),
    text: z
      .string()
      .describe(
        'The exact text start–end covers in the stored content. The edit is refused if it is not there. That catches most cuts sent twice, not all, so re-read before resending.',
      ),
  }),
  z.object({
    op: z.literal('add-annotation'),
    passageUuid: z
      .string()
      .describe(
        'Passage to annotate: a stored passage uuid, or the key of an insert-passage earlier in this call.',
      ),
    kind: z
      .string()
      .describe(
        'Annotation kind, e.g. mention, glossary-instance, end-note-link, span, link, heading.',
      ),
    start: z
      .number()
      .int()
      .nonnegative()
      .describe('Offset into the stored content, before any edit is applied.'),
    end: z
      .number()
      .int()
      .nonnegative()
      .optional()
      .describe(
        'Exclusive end offset. Omit for a zero-length marker such as a folio mention.',
      ),
    text: z
      .string()
      .optional()
      .describe(
        'The exact text start–end covers in the stored content. The edit is refused if it is not there. Send it whenever offsets come from an earlier read, such as a snapshot.',
      ),
    data: z
      .record(z.string(), z.unknown())
      .optional()
      .describe(
        'Kind-specific attributes, e.g. { "entity": "<uuid>", "linkType": "folio", "linkToh": "toh772", "isSameWork": true } for a folio mention, whose label comes from its folio. linkToh is the folio\'s own toh, the catalogue entry it belongs to; it is not the toh view the marker shows in, which is the op\'s toh; a toh key inside data is not read. A bampo or volume marker is a folio mention on the folio it sits on, with "subtype": "bampo" or "volume" and its label as "text" (e.g. "[B1]", "[V26]").',
      ),
    toh: z
      .array(z.string())
      .optional()
      .describe(
        'The toh views the annotation shows in, e.g. ["toh772"], each one of the work\'s tohs as stored (toh772, not Toh 772); any other value refuses the call. Omit, or send [], for an annotation that shows in every view. This is not data.linkToh, the folio\'s own toh.',
      ),
  }),
  z.object({
    op: z.literal('remove-annotation'),
    passageUuid: z.string().describe('Passage the annotation belongs to.'),
    annotationUuid: z.string().describe('Annotation to remove.'),
  }),
  z.object({
    op: z.literal('insert-passage'),
    before: z
      .string()
      .describe(
        'Existing passage the new one goes before. It takes that passage sort; the save path opens the slot.',
      ),
    content: z.string().describe('Plain text content of the new passage.'),
    label: z
      .string()
      .optional()
      .describe('Passage label. Omit for an unlabelled passage.'),
    type: z
      .string()
      .optional()
      .describe('Passage type. Defaults to the type of the anchor passage.'),
    key: z
      .string()
      .min(1)
      .optional()
      .describe(
        'A name you choose for the new passage, unique in the call and not a uuid, e.g. "new-head". An add-annotation in the same call names it as its passageUuid, so the passage is inserted and filled in one all-or-nothing write. Only add-annotation can name a key; the dry run lists the passage by its key, since its uuid is fixed only when it is written.',
      ),
  }),
]);

const inputSchema = {
  workUuid: z.string().describe('UUID of the work being edited.'),
  edits: z
    .array(passageEditSchema)
    .describe(
      'Edits to apply. Offsets are read in the coordinates of the stored passage, before any edit in this list is applied.',
    ),
  dryRun: z
    .boolean()
    .optional()
    .describe(
      'Compute and return the result without writing it. Use this to show the editor what would change.',
    ),
};

/**
 * Write tool that edits passages of a work that already has content, from a
 * list of edits. Requires `editor.edit`.
 */
export function createApplyPassageEditsTool(
  client: DataClient,
): McpToolDefinition {
  return {
    name: 'apply-passage-edits',
    description:
      'Deprecated alias of apply-work-edits, kept for installed plugins; use apply-work-edits for new work. Edit passages of a work that already has content. Send what to change — delete a span of text, add or remove an annotation, insert a passage — and the offsets of every other annotation on those passages are re-mapped for you, with the ones you do not name carried through untouched. All offsets are read in the coordinates of the stored passage, so you never account for what your own edits moved. Every write is all-or-nothing. If the result says applied "unknown", re-read the passages before issuing anything again. Use apply-entity-import instead to fill an empty work. Run with dryRun first and show the editor the result before writing. Requires editor permissions.',
    inputSchema,
    annotations: {
      title: 'Apply Passage Edits',
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
    handler: async ({ workUuid, edits, dryRun }) => {
      const allowed = await hasPermission({
        client,
        permission: 'editor.edit',
      });
      if (!allowed) {
        return errorResult(
          'This tool requires the editor.edit permission on the current account.',
        );
      }

      try {
        const result = await applyPassageEdits({
          client,
          workUuid,
          edits: edits as PassageEdit[],
          dryRun,
        });

        if (result.applied === 'unknown') {
          return errorResult(
            `applied: "unknown". ${result.error ?? 'The save may have been applied.'} Re-read the passages with get-passage and compare them with what you sent before issuing any edit again; do not retry blindly.`,
          );
        }
        if (!result.success) {
          const warnings = result.warnings.map((w) => w.message);
          return errorResult(
            [
              result.error ?? 'Failed to apply passage edits.',
              ...warnings,
            ].join('\n'),
          );
        }

        return jsonResult({
          applied: result.applied,
          dryRun: result.dryRun,
          warnings: result.warnings,
          passages: result.passages.map((passage) => ({
            uuid: passage.uuid,
            label: passage.label,
            sort: passage.sort,
            content: passage.content,
            annotations: passage.annotations.length,
          })),
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return errorResult(message);
      }
    },
  };
}
