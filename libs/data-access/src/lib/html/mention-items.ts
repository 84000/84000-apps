import { isUuid } from '@eightyfourthousand/lib-utils';

/** What a stored mention can point at. */
export const MENTION_LINK_TYPES = [
  'work',
  'passage',
  'folio',
  'glossary',
  'bibliography',
] as const;

export type MentionLinkType = (typeof MENTION_LINK_TYPES)[number];

/**
 * One item of a mention's `data-items`, as a stored body may carry it: the
 * fields the editor's `mention` node writes and reads back, and no others.
 */
export type StoredMentionItem = {
  /** The mention's own id. */
  uuid: string;
  /** The target's uuid. */
  entity: string;
  linkType: MentionLinkType;
  /** A label someone set by hand; shown in preference to `displayText`. */
  text?: string;
  /** The label the picker offered. */
  displayText?: string;
  isSameWork?: boolean;
  subtype?: string;
  /** The Toh a folio or passage mention was picked under. */
  linkToh?: string;
};

/** The longest value an optional text field of an item may hold. */
const MAX_FIELD_LENGTH = 500;

const OPTIONAL_TEXT_FIELDS = [
  'text',
  'displayText',
  'subtype',
  'linkToh',
] as const;

const isLinkType = (value: unknown): value is MentionLinkType =>
  typeof value === 'string' &&
  (MENTION_LINK_TYPES as readonly string[]).includes(value);

/**
 * One parsed item, reduced to the stored fields, or null when it is not one a
 * comment may store: `uuid` and `entity` must be uuids, `linkType` a known
 * kind, and each optional field of its type.
 */
const storedItem = (value: unknown): StoredMentionItem | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;

  const raw = value as Record<string, unknown>;
  const { uuid, entity, linkType, isSameWork } = raw;
  if (typeof uuid !== 'string' || !isUuid(uuid)) return null;
  if (typeof entity !== 'string' || !isUuid(entity)) return null;
  if (!isLinkType(linkType)) return null;

  const item: StoredMentionItem = { uuid, entity, linkType };
  for (const field of OPTIONAL_TEXT_FIELDS) {
    const text = raw[field];
    if (text === undefined || text === null) continue;
    if (typeof text !== 'string' || text.length > MAX_FIELD_LENGTH) {
      return null;
    }
    if (text) item[field] = text;
  }
  if (isSameWork !== undefined && isSameWork !== null) {
    if (typeof isSameWork !== 'boolean') return null;
    if (isSameWork) item.isSameWork = true;
  }

  return item;
};

/**
 * The items of a mention's `data-items` (already decoded from the attribute),
 * or null when it is not a mention a comment may store: not a JSON array, an
 * empty one, more than `max` items, or any item that `storedItem` refuses.
 *
 * All or nothing: a mention whose items do not all hold is not stored as a
 * mention, so what it shows cannot disagree with what it claims to point at.
 */
export const storedMentionItems = (
  dataItems: string | undefined,
  max: number,
): StoredMentionItem[] | null => {
  if (!dataItems) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(dataItems);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed) || parsed.length === 0 || parsed.length > max) {
    return null;
  }

  const items = parsed.map(storedItem);
  return items.every((item): item is StoredMentionItem => item !== null)
    ? items
    : null;
};

/**
 * The attributes of a mention's link, built from its item alone.
 *
 * Whatever the link was written with is ignored, so the link a reader follows
 * always goes where the item says. The `href` is site-relative and built from
 * two checked values, so it can name no scheme.
 */
export const mentionLinkAttributes = (
  item: StoredMentionItem,
): Record<string, string> => ({
  class: 'mention-link',
  type: 'mention',
  uuid: item.uuid,
  entity: item.entity,
  'entity-type': item.linkType,
  href: `/entity/${item.linkType}/${item.entity}`,
  target: '_blank',
  rel: 'noreferrer noopener',
});
