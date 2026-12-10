import {
  commentMentionLabel,
  normalizeToh,
  type CommentMention,
  type CommentMentionInput,
} from '@eightyfourthousand/data-access';

/** A mention in a composer: what will be written, and how it reads. */
export type CommentMentionDraft = {
  workUuid: string;
  toh: string;
  folio?: string;
  passageUuid?: string;
  passageLabel?: string;
  label: string;
};

/** A draft for a work, narrowed to a folio or a passage when given. */
export const mentionDraft = (
  mention: Omit<CommentMentionDraft, 'label'>,
): CommentMentionDraft => ({
  workUuid: mention.workUuid,
  toh: mention.toh,
  ...(mention.folio ? { folio: mention.folio } : {}),
  ...(mention.passageUuid
    ? { passageUuid: mention.passageUuid, passageLabel: mention.passageLabel }
    : {}),
  label: commentMentionLabel(mention),
});

/** A saved comment's mentions, as a composer edits them. */
export const mentionDrafts = (
  mentions: readonly CommentMention[] = [],
): CommentMentionDraft[] =>
  mentions.map(
    ({ workUuid, toh, folio, passageUuid, passageLabel, label }) => ({
      workUuid,
      toh,
      ...(folio ? { folio } : {}),
      ...(passageUuid ? { passageUuid, passageLabel } : {}),
      label,
    }),
  );

/** A draft as it is written. */
export const mentionInput = ({
  workUuid,
  toh,
  folio,
  passageUuid,
}: CommentMentionDraft): CommentMentionInput => ({
  workUuid,
  toh,
  ...(folio ? { folio } : {}),
  ...(passageUuid ? { passageUuid } : {}),
});

/** Whether two lists would write the same mentions. */
export const sameMentions = (
  a: readonly CommentMentionDraft[],
  b: readonly CommentMentionDraft[],
) =>
  a.length === b.length &&
  a.every(
    (mention, i) =>
      mention.workUuid === b[i].workUuid && mention.label === b[i].label,
  );

/**
 * The Toh to mention a work by: of the work's catalogued Tohs (a comma list
 * for a work in several), the one the search named, else its first.
 */
export const chosenToh = (tohs: string, query: string): string => {
  const list = tohs
    .split(',')
    .map((toh) => toh.trim())
    .filter(Boolean);
  const asked = normalizeToh(query);
  return (asked && list.find((toh) => toh === asked)) || list[0] || '';
};
