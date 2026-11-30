import type { GraphQLContext } from '../../context';
import type { WorkParent } from '../work/work.types';
import { parseToh } from '@eightyfourthousand/lib-utils';

export const imprintResolver = async (
  parent: WorkParent,
  _args: unknown,
  ctx: GraphQLContext,
) => {
  // Use selectedToh from work query or default to first toh in the work
  const toh = parent.selectedToh ?? parent.toh[0];

  if (!toh) {
    return null;
  }

  const imprint = await ctx.loaders.imprintsByWorkToh.load({
    uuid: parent.uuid,
    toh,
  });

  if (!imprint) {
    return null;
  }

  // Transform to GraphQL schema format
  return {
    toh: imprint.toh ?? parseToh(toh),
    section: imprint.section,
    version: imprint.version ?? null,
    restriction: imprint.restriction,
    publishYear: imprint.publishYear,
    tibetanAuthors: imprint.tibetanAuthors,
    isAuthorContested: imprint.isAuthorContested,
    sourceDescription: imprint.sourceDescription,
    publisherStatement: imprint.publisherStatement,
    tibetanTranslators: imprint.tibetanTranslators,
    license: {
      name: imprint.license.name ?? null,
      link: imprint.license.link ?? null,
      description: imprint.license.description ?? null,
    },
    mainTitles: imprint.mainTitles
      ? {
          tibetan: imprint.mainTitles.bo ?? null,
          english: imprint.mainTitles.en ?? null,
          wylie: imprint.mainTitles['Bo-Ltn'] ?? null,
          sanskrit: imprint.mainTitles['Sa-Ltn'] ?? null,
        }
      : null,
    longTitles: imprint.longTitles
      ? {
          tibetan: imprint.longTitles.bo ?? null,
          english: imprint.longTitles.en ?? null,
          wylie: imprint.longTitles['Bo-Ltn'] ?? null,
          sanskrit: imprint.longTitles['Sa-Ltn'] ?? null,
        }
      : null,
    subtitles: imprint.subtitles
      ? {
          tibetan: imprint.subtitles.bo ?? null,
          english: imprint.subtitles.en ?? null,
          wylie: imprint.subtitles['Bo-Ltn'] ?? null,
          sanskrit: imprint.subtitles['Sa-Ltn'] ?? null,
        }
      : null,
  };
};
