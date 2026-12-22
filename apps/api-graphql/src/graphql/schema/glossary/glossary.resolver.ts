import type { GraphQLContext } from '../../context';
import type { WorkParent } from '../work/work.types';
import {
  getGlossaryInstance,
  getGlossaryInstances,
  getGlossaryTermExcerpts,
  getGlossaryTermInstances,
  getWorkGlossaryTermsPage,
  searchWorkGlossaryTerms,
} from '@eightyfourthousand/data-access';

type PaginationDirection = 'FORWARD' | 'BACKWARD' | 'AROUND';

export const glossaryTermPassagesResolver = async (
  parent: { uuid: string },
  args: { first?: number; after?: string },
  ctx: GraphQLContext,
) => {
  // Through the loader, so a page of terms costs one query rather than one per
  // term. See glossary-passages.loader.ts.
  return ctx.loaders.glossaryPassagesByTerm.load({
    uuid: parent.uuid,
    first: args.first,
    after: args.after,
  });
};

export const glossaryInstanceResolver = async (
  _parent: unknown,
  args: { uuid: string },
  ctx: GraphQLContext,
) => {
  const instance = await getGlossaryInstance({
    client: ctx.supabase,
    uuid: args.uuid,
    withReconstructed: true,
    source: ctx.source,
  });

  return instance ?? null;
};

export const glossaryTermPassagesPageResolver = async (
  _parent: unknown,
  args: { uuid: string; first?: number; after?: string },
  ctx: GraphQLContext,
) => {
  return ctx.loaders.glossaryPassagesByTerm.load({
    uuid: args.uuid,
    first: args.first,
    after: args.after,
  });
};

export const glossaryTermExcerptsResolver = async (
  _parent: unknown,
  args: { uuid: string; toh?: string; first?: number; after?: string },
  ctx: GraphQLContext,
) => {
  const page = await getGlossaryTermExcerpts({
    client: ctx.supabase,
    uuid: args.uuid,
    toh: args.toh,
    first: args.first,
    after: args.after,
    source: ctx.source,
  });
  if (!page) return null;

  return {
    ...page,
    items: page.items.map(({ excerpt, ...item }) => ({ ...item, ...excerpt })),
  };
};

/** A page of an entry's instances, for the editor only. */
export const glossaryTermInstancesResolver = async (
  _parent: unknown,
  args: { uuid: string; toh?: string; first?: number; offset?: number },
  ctx: GraphQLContext,
) => {
  if (ctx.source !== 'draft') return null;

  return getGlossaryTermInstances({
    client: ctx.supabase,
    uuid: args.uuid,
    toh: args.toh,
    first: args.first,
    offset: args.offset,
  });
};

export const workGlossaryResolver = async (
  parent: WorkParent,
  args: { withAttestations?: boolean },
  ctx: GraphQLContext,
) => {
  // Published reads the published terms; only draft reads the draft glossary
  // tables, which need editor.read.
  const instances = await getGlossaryInstances({
    client: ctx.supabase,
    uuid: parent.uuid,
    withAttestations: args.withAttestations ?? false,
    source: ctx.source,
  });

  return instances;
};

export const workGlossaryTermsResolver = async (
  parent: WorkParent,
  args: {
    cursor?: string;
    limit?: number;
    direction?: PaginationDirection;
    withAttestations?: boolean;
  },
  ctx: GraphQLContext,
) => {
  return getWorkGlossaryTermsPage({
    client: ctx.supabase,
    workUuid: parent.uuid,
    limit: args.limit,
    cursor: args.cursor ?? null,
    direction: args.direction ?? 'FORWARD',
    withAttestations: args.withAttestations ?? false,
    withReconstructed: true,
    source: ctx.source,
  });
};

export const searchWorkGlossaryTermsResolver = async (
  parent: WorkParent,
  args: {
    query: string;
    limit?: number;
    withAttestations?: boolean;
  },
  ctx: GraphQLContext,
) => {
  return searchWorkGlossaryTerms({
    client: ctx.supabase,
    workUuid: parent.uuid,
    query: args.query,
    limit: args.limit,
    withAttestations: args.withAttestations ?? false,
    withReconstructed: true,
    source: ctx.source,
  });
};
