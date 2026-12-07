import type { JSONContent } from '@tiptap/core';

/** A text node, with marks named by type. */
export const t = (text: string, marks?: string[]): JSONContent => ({
  type: 'text',
  text,
  ...(marks && { marks: marks.map((type) => ({ type })) }),
});

/** A node of `type`, leaving out empty content and absent attrs. */
export const node = (
  type: string,
  content: JSONContent[] = [],
  attrs?: object,
) => ({
  type,
  ...(attrs && { attrs }),
  ...(content.length && { content }),
});

/** A paragraph. */
export const p = (...content: JSONContent[]) => node('paragraph', content);

/** A document. */
export const doc = (...content: JSONContent[]) => node('doc', content);
