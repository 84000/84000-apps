import { decodeEntities } from '@eightyfourthousand/lib-utils/string';

/** How a StarDict entry's text is typed: `h` is HTML, `m` is plain text. */
export type DefinitionType = 'h' | 'm';

const BLOCKS =
  'address|blockquote|br|center|dd|div|dl|dt|h[1-6]|hr|li|ol|p|pre|table|tbody|td|th|thead|tr|ul';
const INLINE =
  'a|abbr|b|big|cite|code|em|font|i|img|q|s|script|small|span|strike|strong|style|sub|sup|tt|u|var';

/**
 * Dictionaries use angle brackets for their own purposes, as in `<yoga>` or
 * `<bdar`, so only elements HTML has are tags.
 */
const tag = (names: string) =>
  new RegExp(`</?(?:${names})(?=[\\s/>])[^<>]*>`, 'gi');
const BLOCK_TAG = tag(BLOCKS);
const INLINE_TAG = tag(INLINE);
/**
 * An end tag or attributes on any other name were added by the program that
 * wrote the HTML, on taking a `<word>` in the text for a tag.
 */
const REPAIR_TAG = /<\/[a-z][^<>]*>|<[a-z][^\s<>]*\s[^<>]*=\s?"[^<>]*>/gi;

/**
 * A definition as plain text: no tags, entities decoded, composed. Block tags
 * become line breaks. An HTML source's own line breaks are only spacing, while
 * a plain-text source's are part of the text.
 */
export const plainText = (definition: string, type: DefinitionType): string => {
  const source = type === 'h' ? definition.replace(/\s+/g, ' ') : definition;
  const untagged = source.replace(BLOCK_TAG, '\n').replace(INLINE_TAG, '');
  const text = decodeEntities(
    type === 'h' ? untagged.replace(REPAIR_TAG, '') : untagged,
  );
  return text
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .normalize('NFC');
};
