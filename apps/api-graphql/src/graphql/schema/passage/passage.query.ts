import type { GraphQLContext } from '../../context';
import {
  getBrokenPassageReferences,
  getPassageByUuidOrXmlId,
} from '@eightyfourthousand/data-access';

export const passageQueries = {
  passage: async (
    _parent: unknown,
    args: { uuid?: string; xmlId?: string },
    ctx: GraphQLContext,
  ) => {
    if (!args.uuid && !args.xmlId) {
      return null;
    }
    return getPassageByUuidOrXmlId({
      client: ctx.supabase,
      uuid: args.uuid,
      xmlId: args.xmlId,
      source: ctx.source,
    });
  },
  brokenPassageReferences: async (
    _parent: unknown,
    _args: unknown,
    ctx: GraphQLContext,
  ) =>
    ctx.source === 'published'
      ? []
      : getBrokenPassageReferences({ client: ctx.supabase }),
};
