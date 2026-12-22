import {
  getWorkGlossaryDefinitions,
  replaceInGlossaryDefinitions,
  type GlossaryDefinitionOccurrence,
} from '@eightyfourthousand/data-access';
import {
  requireEditorEditPermission,
  type GraphQLContext,
} from '../../context';

/** Every stored definition of a work's glossary, for the editor only. */
export const glossaryDefinitionsResolver = async (
  _parent: unknown,
  args: { workUuid: string },
  ctx: GraphQLContext,
) =>
  ctx.source === 'draft'
    ? getWorkGlossaryDefinitions({
        client: ctx.supabase,
        workUuid: args.workUuid,
      })
    : null;

const failed = {
  success: false,
  stale: false,
  outcomeUnknown: false,
  replacedOccurrenceCount: 0,
  entries: [],
};

/** Replaces text in a work's glossary definitions. Requires editor.edit. */
export const replaceInGlossaryDefinitionsMutation = async (
  _parent: unknown,
  args: {
    workUuid: string;
    searchText: string;
    replaceText: string;
    occurrence?: GlossaryDefinitionOccurrence | null;
  },
  ctx: GraphQLContext,
) => {
  const permission = await requireEditorEditPermission(ctx);
  if (!permission.ok) return { ...failed, error: permission.error };

  const result = await replaceInGlossaryDefinitions({
    client: ctx.supabase,
    workUuid: args.workUuid,
    searchText: args.searchText,
    replaceText: args.replaceText,
    occurrence: args.occurrence ?? undefined,
  });
  if (result.success) {
    return { ...result, stale: false, outcomeUnknown: false };
  }
  return {
    ...failed,
    error: result.error,
    stale: result.reason === 'stale' || result.reason === 'not-found',
    outcomeUnknown: result.outcomeUnknown,
  };
};
