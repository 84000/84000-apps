import { compareToh } from '@eightyfourthousand/lib-utils';
import { normalizeCommentTag, type DataClient } from '../types';
import { getCommentAnchors } from '../comment/anchors';
import { getCommentMentions } from '../comment/mentions';
import {
  PAGE_SIZE,
  readLinkPassages,
  readLinkWorks,
  readRowsIn,
  workRef,
  type LinkWorkRef,
} from './reads';

/** The tag that marks a comment as a link waiting for its target. */
export const PENDING_LINK_TAG = 'pending';

/** What a pending link points at. */
export type PendingLinkTarget = LinkWorkRef & {
  linkType: string;
  entityUuid: string;
  /** The folio (`F.12.a`) or passage label, for a folio or passage target. */
  location: string | null;
};

/** A pending link whose target work is now published. */
export type PendingLinkToPublished = {
  commentUuid: string;
  target: PendingLinkTarget;
  /** The work the comment sits on; null when it cannot be placed. */
  source: LinkWorkRef | null;
  /** The passage the comment is anchored on, if any. */
  passageUuid: string | null;
  passageLabel: string | null;
  /** The passage text the comment is anchored on. */
  anchoredText: string;
};

type PendingRoot = {
  uuid: string;
  entity_uuid: string;
  entity_type: string;
};

type FolioRow = {
  uuid: string;
  folio_uuid: string;
  folio_number: number | null;
  side: string | null;
};

type BibliographyRow = { uuid: string; work_uuid: string };

/** Every open, top-level comment tagged pending, by uuid. */
const readOpenPendingRoots = async (
  client: DataClient,
): Promise<PendingRoot[] | null> => {
  const tag = normalizeCommentTag(PENDING_LINK_TAG) as string;
  const roots: PendingRoot[] = [];
  let after: string | null = null;

  for (;;) {
    let query = client
      .from('comments')
      .select('uuid, entity_uuid, entity_type')
      .contains('tags', [tag])
      .is('parent_uuid', null)
      .is('resolved_at', null);
    if (after) query = query.gt('uuid', after);

    const { data, error } = await query
      .order('uuid', { ascending: true })
      .limit(PAGE_SIZE);

    if (error) {
      console.error('Error reading pending comments:', error);
      return null;
    }

    const page = (data ?? []) as PendingRoot[];
    roots.push(...page);
    if (page.length < PAGE_SIZE) return roots;
    after = page[page.length - 1].uuid;
  }
};

/** `F.12.a` for each folio uuid, from the first row that names it. */
const readFolioLabels = async (
  client: DataClient,
  folioUuids: string[],
): Promise<Map<string, string> | null> => {
  const rows = await readRowsIn<FolioRow>({
    client,
    table: 'temp_tibetan_works_folios',
    columns: 'uuid, folio_uuid, folio_number, side',
    column: 'folio_uuid',
    values: folioUuids,
    orderBy: 'uuid',
  });
  if (!rows) return null;

  const labels = new Map<string, string>();
  for (const row of rows) {
    if (labels.has(row.folio_uuid) || row.folio_number === null) continue;
    labels.set(
      row.folio_uuid,
      `F.${row.folio_number}${row.side ? `.${row.side}` : ''}`,
    );
  }
  return labels;
};

/**
 * Every open pending link whose target work now has a published version,
 * sorted by the target's Toh: one row per top-level, unresolved comment tagged
 * `pending` and each published work it mentions. Null when a read fails.
 */
export const getPendingLinksToPublished = async ({
  client,
}: {
  client: DataClient;
}): Promise<PendingLinkToPublished[] | null> => {
  const roots = await readOpenPendingRoots(client);
  if (!roots) return null;
  if (roots.length === 0) return [];

  const mentionsByComment = await getCommentMentions({
    client,
    commentUuids: roots.map((root) => root.uuid),
  });
  if (!mentionsByComment) return null;

  const targetWorks = new Set<string>();
  for (const mentions of mentionsByComment.values()) {
    for (const mention of mentions) {
      if (mention.workUuid) targetWorks.add(mention.workUuid);
    }
  }
  const works = await readLinkWorks(client, [...targetWorks]);
  if (!works) return null;

  // Each comment's published targets, once per target entity.
  const links = roots.flatMap((root) => {
    const seen = new Set<string>();
    return (mentionsByComment.get(root.uuid) ?? [])
      .filter((mention) => {
        const work = mention.workUuid ? works.get(mention.workUuid) : undefined;
        if (!work?.published || seen.has(mention.entity)) return false;
        seen.add(mention.entity);
        return true;
      })
      .map((mention) => ({ root, mention }));
  });
  if (links.length === 0) return [];

  const linkedRoots = [...new Set(links.map(({ root }) => root))];
  const anchors = await getCommentAnchors({
    client,
    commentUuids: linkedRoots.map((root) => root.uuid),
  });
  if (!anchors) return null;

  // A comment sits on the passage its mark is on, else the one it was written on.
  const hostPassage = new Map<string, string>();
  for (const root of linkedRoots) {
    const anchor = anchors.get(root.uuid)?.[0];
    if (anchor) hostPassage.set(root.uuid, anchor.passageUuid);
    else if (root.entity_type === 'passage') {
      hostPassage.set(root.uuid, root.entity_uuid);
    }
  }

  const targetPassages = links
    .filter(({ mention }) => mention.linkType === 'passage')
    .map(({ mention }) => mention.entity);
  const passages = await readLinkPassages(client, [
    ...hostPassage.values(),
    ...targetPassages,
  ]);
  if (!passages) return null;

  const folioLabels = await readFolioLabels(
    client,
    links
      .filter(({ mention }) => mention.linkType === 'folio')
      .map(({ mention }) => mention.entity),
  );
  if (!folioLabels) return null;

  const bibliographyRows = await readRowsIn<BibliographyRow>({
    client,
    table: 'bibliographies',
    columns: 'uuid, work_uuid',
    column: 'uuid',
    values: linkedRoots
      .filter((root) => root.entity_type === 'bibliography')
      .map((root) => root.entity_uuid),
    orderBy: 'uuid',
  });
  if (!bibliographyRows) return null;
  const bibliographyWork = new Map(
    bibliographyRows.map((row) => [row.uuid, row.work_uuid]),
  );

  const sourceWorkOf = (root: PendingRoot): string | undefined => {
    const passageUuid = hostPassage.get(root.uuid);
    if (passageUuid) return passages.get(passageUuid)?.workUuid;
    if (root.entity_type === 'bibliography') {
      return bibliographyWork.get(root.entity_uuid);
    }
    return undefined;
  };

  const sourceWorks = await readLinkWorks(client, [
    ...new Set(
      linkedRoots
        .map(sourceWorkOf)
        .filter((uuid): uuid is string => Boolean(uuid)),
    ),
  ]);
  if (!sourceWorks) return null;

  const rows = links.map(({ root, mention }): PendingLinkToPublished => {
    const target = works.get(mention.workUuid as string);
    const passageUuid = hostPassage.get(root.uuid) ?? null;
    const anchor = anchors.get(root.uuid)?.[0];
    const sourceWork = sourceWorkOf(root);
    const location =
      mention.linkType === 'folio'
        ? (folioLabels.get(mention.entity) ?? null)
        : mention.linkType === 'passage'
          ? (passages.get(mention.entity)?.label ?? null)
          : null;

    return {
      commentUuid: root.uuid,
      target: {
        uuid: mention.workUuid as string,
        toh: target?.toh ?? mention.toh ?? null,
        title: target?.title ?? null,
        linkType: mention.linkType,
        entityUuid: mention.entity,
        location,
      },
      source: sourceWork ? workRef(sourceWorks.get(sourceWork)) : null,
      passageUuid,
      passageLabel: passageUuid
        ? (passages.get(passageUuid)?.label ?? null)
        : null,
      anchoredText: anchor?.text ?? '',
    };
  });

  return rows.sort(
    (a, b) =>
      compareToh(a.target.toh ?? '', b.target.toh ?? '') ||
      compareToh(a.source?.toh ?? '', b.source?.toh ?? '') ||
      a.commentUuid.localeCompare(b.commentUuid),
  );
};

/**
 * How many pending comments in each source work point at a published work,
 * keyed by work uuid. A comment that names several published works counts once.
 */
export const countPendingLinksByWork = (
  links: readonly PendingLinkToPublished[],
): Map<string, number> => {
  const comments = new Map<string, Set<string>>();
  for (const { source, commentUuid } of links) {
    if (!source) continue;
    const set = comments.get(source.uuid) ?? new Set<string>();
    set.add(commentUuid);
    comments.set(source.uuid, set);
  }
  return new Map([...comments].map(([uuid, set]) => [uuid, set.size]));
};
