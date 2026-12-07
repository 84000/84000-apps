import { Editor, type JSONContent } from '@tiptap/core';
import { type Node as PMNode } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import { parseMarkdown } from './markdown-codec';
import { createMarkdownExtensions } from './markdown-extensions';

const PASTE = '1. one\n2. two';

const pastePlainText = (editor: Editor, text: string) => {
  const event = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', {
    value: {
      getData: (type: string) => (type === 'text/plain' ? text : ''),
      types: ['text/plain'],
    },
  });
  editor.view.dom.dispatchEvent(event);
};

/** Pastes `PASTE` at `offset` into the first node that `at` accepts. */
const pasteInto = (
  source: string,
  at: (node: PMNode) => boolean,
  offset: number,
) => {
  const editor = new Editor({
    extensions: createMarkdownExtensions(),
    content: parseMarkdown(source),
  });
  let position = -1;
  editor.state.doc.descendants((node, pos) => {
    if (position < 0 && at(node)) {
      position = pos + offset;
    }
  });
  editor.view.dispatch(
    editor.state.tr.setSelection(
      TextSelection.create(editor.state.doc, position),
    ),
  );
  pastePlainText(editor, PASTE);
  const doc = editor.getJSON();
  editor.destroy();
  return doc;
};

const types = (doc: JSONContent): string[] =>
  (doc.content ?? []).flatMap((node) => [node.type ?? '', ...types(node)]);

describe('policy editor plain-text paste', () => {
  it('turns numbered lines into a list in prose', () => {
    const doc = pasteInto(
      'Intro.\n',
      (node) => node.type.name === 'paragraph',
      1,
    );
    expect(types(doc)).toContain('orderedList');
  });

  it('keeps numbered lines as text in a code block', () => {
    const doc = pasteInto(
      'Intro.\n\n```\nbefore after\n```\n',
      (node) => node.type.name === 'codeBlock',
      1 + 'before '.length,
    );
    expect(types(doc)).not.toContain('orderedList');
    expect(doc.content?.[1]).toMatchObject({
      type: 'codeBlock',
      content: [{ type: 'text', text: `before ${PASTE}after` }],
    });
  });

  it('keeps numbered lines as text in inline code', () => {
    const doc = pasteInto(
      'Intro `before after` end.\n',
      (node) =>
        node.isText && node.marks.some((mark) => mark.type.name === 'code'),
      'before '.length,
    );
    expect(types(doc)).not.toContain('orderedList');
    expect(JSON.stringify(doc)).toContain('before 1. one');
    expect(JSON.stringify(doc)).toContain('2. two');
  });
});
