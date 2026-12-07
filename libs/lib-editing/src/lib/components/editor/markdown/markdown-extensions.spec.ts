import { Editor, type JSONContent } from '@tiptap/core';
import { type Node as PMNode } from '@tiptap/pm/model';
import { AllSelection, TextSelection } from '@tiptap/pm/state';
import {
  checkMarkdownRoundTrip,
  parseMarkdown,
  serializeMarkdown,
} from './markdown-codec';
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

/**
 * Pastes `PASTE` over `length` characters from `offset` into the first node
 * that `at` accepts.
 */
const pasteInto = (
  source: string | JSONContent,
  at: (node: PMNode) => boolean,
  offset: number,
  length = 0,
) => {
  const editor = new Editor({
    extensions: createMarkdownExtensions(),
    content: typeof source === 'string' ? parseMarkdown(source) : source,
  });
  let position = -1;
  editor.state.doc.descendants((node, pos) => {
    if (position < 0 && at(node)) {
      position = pos + offset;
    }
  });
  editor.view.dispatch(
    editor.state.tr.setSelection(
      TextSelection.create(editor.state.doc, position, position + length),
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

  it('turns numbered lines into a list over prose selected after inline code', () => {
    const doc = pasteInto(
      'Intro `code` after text.\n',
      (node) => node.isText && node.text === ' after text.',
      0,
      ' after'.length,
    );
    expect(types(doc)).toContain('orderedList');
  });

  it('keeps numbered lines as text over a selected inline code span', () => {
    const doc = pasteInto(
      'Intro `code` after text.\n',
      (node) => node.isText && node.text === 'code',
      0,
      'code'.length,
    );
    expect(types(doc)).not.toContain('orderedList');
    expect(JSON.stringify(doc)).toContain('1. one');
  });

  it('starts the paragraph after a pasted list without whitespace', () => {
    for (const [offset, length, rest] of [
      [0, 'Intro `code`'.length - 2, 'after text.'],
      ['Intro `code` after'.length - 2, 0, 'text.'],
    ] as const) {
      const doc = pasteInto(
        'Intro `code` after text.\n',
        (node) => node.type.name === 'paragraph',
        1 + offset,
        length,
      );
      expect(types(doc)).toContain('orderedList');
      expect(JSON.stringify(doc.content?.at(-1))).toContain(`"text":"${rest}"`);
      expect(serializeMarkdown(doc).exact).toBe(true);
    }
  });

  it('leaves an untouched code block after a pasted list as it was', () => {
    const doc = pasteInto(
      'Intro.\n\n```\n    x = 1\n```\n',
      (node) => node.type.name === 'paragraph',
      1,
      'Intro.'.length,
    );
    expect(types(doc)).toContain('orderedList');
    expect(doc.content?.at(-1)).toMatchObject({
      type: 'codeBlock',
      content: [{ type: 'text', text: '    x = 1' }],
    });
  });

  it('keeps a hard break after a pasted list', () => {
    const doc = pasteInto(
      {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'Intro' },
              { type: 'hardBreak' },
              { type: 'text', text: ' rest' },
            ],
          },
        ],
      },
      (node) => node.type.name === 'paragraph',
      1 + 'Intro'.length,
    );
    expect(types(doc)).toContain('hardBreak');
    expect(JSON.stringify(doc)).toContain('" rest"');
  });

  it('turns numbered lines into a list over a whole document with inline code', () => {
    const editor = new Editor({
      extensions: createMarkdownExtensions(),
      content: parseMarkdown('Intro `code` after text.\n'),
    });
    editor.view.dispatch(
      editor.state.tr.setSelection(new AllSelection(editor.state.doc)),
    );
    pastePlainText(editor, PASTE);
    const doc = editor.getJSON();
    editor.destroy();
    expect(types(doc)).toContain('orderedList');
  });
});

describe('policy editor ordered list type', () => {
  const lists = (content: string | JSONContent) => {
    const editor = new Editor({
      extensions: createMarkdownExtensions(),
      content,
    });
    const found = [...editor.view.dom.querySelectorAll('ol')].map((ol) => ({
      type: ol.getAttribute('type'),
      listType: ol.getAttribute('data-list-type'),
    }));
    const doc = editor.getJSON();
    editor.destroy();
    return { found, doc };
  };

  it('repeats a list type as data-list-type, case kept', () => {
    const { found } = lists(
      parseMarkdown(
        '1. one\n\nText.\n\na. x\n\nText.\n\nA. x\n\nText.\n\ni. x\n\nText.\n\nIV. x\n',
      ),
    );
    expect(found).toEqual([
      { type: null, listType: null },
      { type: 'a', listType: 'a' },
      { type: 'A', listType: 'A' },
      { type: 'i', listType: 'i' },
      { type: 'I', listType: 'I' },
    ]);
  });

  it('ignores data-list-type when parsing HTML', () => {
    expect(lists('<ol data-list-type="A"><li><p>x</p></li></ol>').doc).toEqual(
      lists('<ol><li><p>x</p></li></ol>').doc,
    );
  });

  it('keeps the bytes of a typed list', () => {
    for (const source of [
      'a. x\nb. y\n',
      'A. x\nB. y\n',
      'i. x\nii. y\n',
      'IV. four\nV. five\n',
    ]) {
      expect(checkMarkdownRoundTrip(source)).toMatchObject({
        ok: true,
        serialized: source,
      });
    }
  });
});
