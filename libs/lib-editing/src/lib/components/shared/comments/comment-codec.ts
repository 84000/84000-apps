import { type Extensions } from '@tiptap/core';
import {
  DOMSerializer,
  Fragment,
  type Node as PMNode,
  type Schema,
} from '@tiptap/pm/model';
import { StarterKit } from '@tiptap/starter-kit';

import { MentionSSR } from '../../editor/extensions/Mention/Mention.ssr';
import type { MentionItem } from '../../editor/extensions/Mention/Mention.ssr';

/**
 * What a comment can hold: paragraphs, line breaks and the editor's own
 * mention node. No formatting; anything else pasted in is read as text.
 *
 * The starter kit's document, paragraph, text, hard break and undo, with the
 * rest of it off.
 */
export const buildCommentSchemaExtensions = (): Extensions => [
  StarterKit.configure({
    blockquote: false,
    bold: false,
    bulletList: false,
    code: false,
    codeBlock: false,
    dropcursor: false,
    gapcursor: false,
    heading: false,
    horizontalRule: false,
    italic: false,
    link: false,
    listItem: false,
    listKeymap: false,
    orderedList: false,
    strike: false,
    trailingNode: false,
    underline: false,
  }),
  // The node alone: the composer adds its suggestion and node view.
  MentionSSR,
];

/**
 * A stored mention names its target outright. `isSameWork` is relative to
 * whoever reads it, and a comment is read across the library (and outside the
 * editor), so it is dropped: the mention serializes with its
 * `/entity/<linkType>/<uuid>` link rather than an in-page `#`.
 */
const storedItems = (items: unknown): MentionItem[] =>
  (Array.isArray(items) ? (items as MentionItem[]) : []).map((item) => {
    const stored = { ...item };
    delete stored.isSameWork;
    return stored;
  });

const serializers = new WeakMap<Schema, DOMSerializer>();

/** The schema's serializer, with mentions written as a stored comment holds them. */
const commentSerializer = (schema: Schema): DOMSerializer => {
  const cached = serializers.get(schema);
  if (cached) return cached;
  const base = DOMSerializer.fromSchema(schema);
  const serializer = new DOMSerializer(
    {
      ...base.nodes,
      mention: (node) =>
        base.nodes['mention'](
          node.type.create({
            ...node.attrs,
            items: storedItems(node.attrs['items']),
          }),
        ),
    },
    base.marks,
  );
  serializers.set(schema, serializer);
  return serializer;
};

/** Whitespace and breaks at either end of a paragraph say nothing. */
const isPadding = (node: PMNode) =>
  node.type.name === 'hardBreak' || (node.isText && !node.text?.trim());

/** A paragraph's content less the padding at its ends, or null when empty. */
const trimmedParagraph = (paragraph: PMNode): PMNode | null => {
  const children: PMNode[] = [];
  paragraph.forEach((child) => children.push(child));
  while (children.length && isPadding(children[0])) children.shift();
  while (children.length && isPadding(children[children.length - 1])) {
    children.pop();
  }
  if (!children.length) return null;

  const { schema } = paragraph.type;
  const first = children[0];
  if (first.isText) {
    children[0] = schema.text(first.text?.trimStart() ?? '', first.marks);
  }
  const last = children[children.length - 1];
  if (last.isText) {
    children[children.length - 1] = schema.text(
      last.text?.trimEnd() ?? '',
      last.marks,
    );
  }
  return paragraph.type.create(paragraph.attrs, Fragment.fromArray(children));
};

/**
 * A composer's document as the fragment a comment is stored as: `<p>`,
 * `<br>` and mention spans, with empty paragraphs and the whitespace at each
 * paragraph's ends dropped. An empty or whitespace-only document is `''`.
 *
 * Needs a document to serialize into, so it runs in the browser only.
 */
export const commentHtmlFromDoc = (doc: PMNode): string => {
  const paragraphs: PMNode[] = [];
  doc.forEach((block) => {
    const trimmed = trimmedParagraph(block);
    if (trimmed) paragraphs.push(trimmed);
  });
  if (!paragraphs.length) return '';

  const container = document.createElement('div');
  container.appendChild(
    commentSerializer(doc.type.schema).serializeFragment(
      Fragment.fromArray(paragraphs),
    ),
  );
  return container.innerHTML;
};

/**
 * Whether every mention in a document has a label. One without is written
 * with no link, and a stored comment keeps a mention only by its link.
 */
export const mentionsAreLabelled = (doc: PMNode): boolean => {
  let labelled = true;
  doc.descendants((node) => {
    if (node.type.name !== 'mention') return labelled;
    const items = (node.attrs['items'] ?? []) as MentionItem[];
    if (
      !items.length ||
      items.some((item) => !(item.text || item.displayText))
    ) {
      labelled = false;
    }
    return false;
  });
  return labelled;
};
