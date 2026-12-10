import { parseToh } from '@eightyfourthousand/lib-utils';
/**
 * A comment's structured reference to a work, optionally narrowed to a folio
 * or a passage of it. Stored in `comment_mentions`, apart from the comment
 * body, which a mention never changes.
 */
export type CommentMention = {
  uuid: string;
  workUuid: string;
  /** The Toh it was written with, as catalogued: `toh3887`, `toh1-1`. */
  toh: string;
  /** `F.111.b`, or a range `F.12.a–F.13.b`. */
  folio?: string;
  /** Absent once the passage is deleted; `passageLabel` stays. */
  passageUuid?: string;
  /** The passage's label when the mention was written, e.g. `2.7.12`. */
  passageLabel?: string;
  /** What a reader sees: `Toh 3887`, `Toh 3887, F.111.b`, `Toh 3887, 2.7.12`. */
  label: string;
};

/** A mention as a writer gives it. Toh defaults to the work's own. */
export type CommentMentionInput = {
  workUuid: string;
  toh?: string;
  folio?: string;
  passageUuid?: string;
};

export type CommentMentionDTO = {
  uuid: string;
  comment_uuid: string;
  position: number;
  work_uuid: string;
  toh: string;
  folio?: string | null;
  passage_uuid?: string | null;
  passage_label?: string | null;
};

/** The columns every mention read selects. */
export const COMMENT_MENTION_COLUMNS =
  'uuid, comment_uuid, position, work_uuid, toh, folio, passage_uuid, passage_label';

/**
 * A mention's readable label. Built from what the row stores, not from the
 * work, so it reads the same whether or not the work is published.
 */
export const commentMentionLabel = ({
  toh,
  folio,
  passageLabel,
}: Pick<CommentMention, 'toh' | 'folio' | 'passageLabel'>): string => {
  const work = parseToh(toh);
  const narrowing = folio ?? passageLabel;
  return narrowing ? `${work}, ${narrowing}` : work;
};

export const commentMentionFromDTO = (
  dto: CommentMentionDTO,
): CommentMention => {
  const mention: CommentMention = {
    uuid: dto.uuid,
    workUuid: dto.work_uuid,
    toh: dto.toh,
    label: '',
  };

  if (dto.folio) mention.folio = dto.folio;
  if (dto.passage_uuid) mention.passageUuid = dto.passage_uuid;
  if (dto.passage_label) mention.passageLabel = dto.passage_label;
  mention.label = commentMentionLabel(mention);

  return mention;
};

/** `F.111.b`, or a range of two such folios joined by an en dash. */
const FOLIO = /^F\.(\d+)\.([ab])(?:\s*[–-]\s*F\.(\d+)\.([ab]))?$/i;

/**
 * A folio as stored: `F.111.b`, a range joined by an en dash. Accepts any
 * case and a hyphen or spaced dash. Undefined when it is not a folio.
 */
export const normalizeCommentMentionFolio = (
  folio: string,
): string | undefined => {
  const match = FOLIO.exec(folio.trim());
  if (!match) return undefined;

  const [, start, startSide, end, endSide] = match;
  const first = `F.${Number(start)}.${startSide.toLowerCase()}`;
  return end ? `${first}–F.${Number(end)}.${endSide.toLowerCase()}` : first;
};
