/**
 * Third-party dictionaries. Read with the caller's own client, so row-level
 * security decides which dictionaries they see.
 */

import {
  cutEntry,
  DictionaryRequestError,
  getDictionaryEntry,
  listDictionaries,
  searchDictionaries,
  type LexiconLanguage,
  type MatchMode,
} from '@eightyfourthousand/lib-lexicon/ssr';
import {
  requireEditorReadPermission,
  type GraphQLContext,
} from '../../context';

/**
 * What `read` returns, for a caller with `editor.read`. A failure the caller
 * can't act on is logged and reported without its details.
 */
const answer = async <T>(
  ctx: GraphQLContext,
  read: (client: GraphQLContext['supabase']) => Promise<T>,
): Promise<T> => {
  const permission = await requireEditorReadPermission(ctx);
  if (!permission.ok) {
    throw new Error('Permission denied: editor.read required');
  }
  try {
    return await read(ctx.supabase);
  } catch (error) {
    if (error instanceof DictionaryRequestError) throw error;
    console.error('Error reading the dictionaries:', error);
    throw new Error('The dictionaries could not be read. Try again shortly.');
  }
};

type SearchArgs = {
  query: string;
  language?: LexiconLanguage | null;
  match?: MatchMode | null;
  dictionaries?: string[] | null;
  limit?: number | null;
};

export const dictionaryQueries = {
  dictionaries: (_parent: unknown, _args: unknown, ctx: GraphQLContext) =>
    answer(ctx, listDictionaries),

  searchDictionaries: (
    _parent: unknown,
    args: SearchArgs,
    ctx: GraphQLContext,
  ) =>
    answer(ctx, async (client) => {
      const found = await searchDictionaries(client, {
        query: args.query,
        language: args.language ?? undefined,
        match: args.match ?? undefined,
        dictionaries: args.dictionaries ?? undefined,
        limit: args.limit ?? undefined,
      });
      return { ...found, results: found.results.map(cutEntry) };
    }),

  dictionaryEntry: (
    _parent: unknown,
    args: { id: string },
    ctx: GraphQLContext,
  ) => answer(ctx, (client) => getDictionaryEntry(client, args.id)),
};
