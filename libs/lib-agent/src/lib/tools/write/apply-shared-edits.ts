import { z } from 'zod';
import type { DataClient, SharedEditOp } from '@eightyfourthousand/data-access';
import {
  applySharedEdits,
  hasPermission,
} from '@eightyfourthousand/data-access';
import type { McpToolDefinition } from '../../types';
import { jsonResult, errorResult } from '../read/util';

const affectedListSchema = z.object({
  entryCount: z.number().optional(),
  creatorCount: z.number().optional(),
  works: z.array(
    z.object({
      workUuid: z.string().optional(),
      toh: z.string().nullable().optional(),
      title: z.string().nullable().optional(),
      entries: z
        .array(
          z.object({
            uuid: z.string(),
            name: z.string().nullable().optional(),
          }),
        )
        .optional(),
      creators: z
        .array(z.object({ uuid: z.string(), type: z.string().optional() }))
        .optional(),
    }),
  ),
});

const affectedUuidsSchema = z.object({
  entries: z.array(z.string()).describe('Every entry uuid in the list.'),
  creators: z
    .array(z.string())
    .optional()
    .describe('Every creator uuid in the list.'),
});

const affectedSchema = z
  .union([affectedListSchema, affectedUuidsSchema])
  .optional()
  .describe(
    "This op's affected list from the dry run: as returned, or just its uuids as { entries, creators }, which is all that is compared. Required to apply; the call is refused if who uses the row has changed since.",
  );

const authorityFields = {
  headword: z.string(),
  headwordLanguage: z
    .string()
    .describe('Language of the headword, e.g. Sa-Ltn, Bo-Ltn, en.'),
  definition: z
    .string()
    .nullable()
    .describe('The standard definition (HTML allowed).'),
};

const nameFields = {
  content: z.string().describe('The name as written in its language.'),
  language: z
    .string()
    .describe('Language code, e.g. en, Bo-Ltn, Sa-Ltn, Pi-Ltn, zh.'),
  contentTransformed: z
    .string()
    .nullable()
    .describe(
      'The Tibetan script, for a Bo-Ltn name. Required when its text changes.',
    ),
};

const expectDescription =
  'Stored values as you last read them (the dry run returns them as before). Required to apply, with a value for every field of set; the call is refused if any differs.';

const opSchema = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('update-authority'),
    uuid: z.uuid().describe('The authority.'),
    set: z.strictObject(authorityFields).partial(),
    expect: z
      .strictObject({
        ...authorityFields,
        headwordLanguage: authorityFields.headwordLanguage.nullable(),
      })
      .partial()
      .optional()
      .describe(expectDescription),
    affected: affectedSchema,
  }),
  z.object({
    op: z.literal('update-name'),
    uuid: z.uuid().describe('The names row (an entry name’s nameUuid).'),
    set: z.strictObject(nameFields).partial(),
    expect: z
      .strictObject({
        ...nameFields,
        language: nameFields.language.nullable(),
      })
      .partial()
      .optional()
      .describe(expectDescription),
    affected: affectedSchema,
  }),
]);

const inputSchema = {
  ops: z
    .array(opSchema)
    .min(1)
    .describe(
      'update-authority edits an authority; update-name edits a names row in place. One op per row.',
    ),
  dryRun: z
    .boolean()
    .optional()
    .describe(
      'Return each row before and after and who uses it, writing nothing. Always dry-run first and show the editor the affected works.',
    ),
};

/**
 * Write tool that edits authorities and names in place, for every work that
 * uses them. Requires `editor.admin`.
 */
export function createApplySharedEditsTool(
  client: DataClient,
): McpToolDefinition {
  return {
    name: 'apply-shared-edits',
    description:
      "Edit rows that several works share: an authority's headword, headword language or standard definition, or a name used by entries in several works or by creators. The change reaches every work using the row. Dry-run first: it returns each row's before and after values and its affected list (every entry using it, grouped by work with Toh and title, and creators). Show that to the editor, then apply with each op's affected list and an expect for every field set; the call is refused if either has changed. All ops are written together or not at all. To change one entry's name without touching other works, use apply-work-edits instead. Requires the editor.admin permission.",
    inputSchema,
    annotations: {
      title: 'Apply Shared Edits',
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
    handler: async ({ ops, dryRun }) => {
      const allowed = await hasPermission({
        client,
        permission: 'editor.admin',
      });
      if (!allowed) {
        return errorResult(
          'This tool requires the editor.admin permission on the current account.',
        );
      }

      try {
        const result = await applySharedEdits({
          client,
          ops: ops as SharedEditOp[],
          dryRun,
        });
        return result.success
          ? jsonResult(result)
          : { ...jsonResult(result), isError: true };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return errorResult(message);
      }
    },
  };
}
