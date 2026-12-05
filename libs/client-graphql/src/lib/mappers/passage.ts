import type {
  Passage,
  PassagesPage,
  BodyItemType,
} from '@eightyfourthousand/data-access';
import { annotationsFromGraphQL, type GraphQLAnnotation } from './annotation';
import { alignmentsFromGraphQL, type GraphQLAlignment } from './alignment';
import { commentsFromGraphQL, type GraphQLComment } from './comment';

/**
 * GraphQL Passage type
 */
export type GraphQLPassage = {
  uuid: string;
  workUuid: string;
  content: string;
  label: string | null;
  sort: number;
  type: string;
  xmlId?: string | null;
  annotations?: GraphQLAnnotation[];
  alignments?: GraphQLAlignment[];
  comments?: GraphQLComment[];
};

/**
 * GraphQL PageInfo type
 */
export type GraphQLPageInfo = {
  nextCursor?: string | null;
  prevCursor?: string | null;
  hasMoreAfter: boolean;
  hasMoreBefore: boolean;
};

/**
 * GraphQL PassageConnection type
 */
export type GraphQLPassageConnection = {
  nodes: GraphQLPassage[];
  pageInfo: GraphQLPageInfo;
};

/**
 * Convert a GraphQL passage to the internal Passage type
 */
export function passageFromGraphQL(
  gqlPassage: GraphQLPassage,
  workUuid?: string,
): Passage {
  const annotations = gqlPassage.annotations
    ? annotationsFromGraphQL(gqlPassage.annotations, gqlPassage.uuid)
    : [];

  const alignments = gqlPassage.alignments
    ? alignmentsFromGraphQL(gqlPassage.alignments)
    : [];

  return {
    uuid: gqlPassage.uuid,
    content: gqlPassage.content,
    // The schema allows a null label; it passes through as the server sent it.
    label: gqlPassage.label as string,
    sort: gqlPassage.sort,
    type: gqlPassage.type as BodyItemType,
    xmlId: gqlPassage.xmlId ?? undefined,
    workUuid: gqlPassage.workUuid ?? workUuid ?? '',
    annotations,
    alignments,
    ...(gqlPassage.comments
      ? { comments: commentsFromGraphQL(gqlPassage.comments) }
      : {}),
  };
}

/**
 * Convert a GraphQL PassageConnection to internal PassagesPage type
 */
export function passagesPageFromGraphQL(
  connection: GraphQLPassageConnection,
  workUuid: string,
): PassagesPage {
  return {
    passages: connection.nodes.map((p) => passageFromGraphQL(p, workUuid)),
    nextCursor: connection.pageInfo.nextCursor ?? undefined,
    prevCursor: connection.pageInfo.prevCursor ?? undefined,
    hasMoreAfter: connection.pageInfo.hasMoreAfter,
    hasMoreBefore: connection.pageInfo.hasMoreBefore,
  };
}
