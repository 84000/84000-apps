import { Editor, type JSONContent } from '@tiptap/core';
import { type Node as PMNode } from '@tiptap/pm/model';
import { AllSelection, TextSelection } from '@tiptap/pm/state';
import { checkMarkdownRoundTrip, parseMarkdown } from './markdown-codec';
import { createMarkdownExtensions } from './markdown-extensions';

const PASTE = '1. one\n2. two';

/**
 * The documents main's editor gives for the pastes below, recorded by running
 * them there: pasted numbered lines stay paragraphs of text.
 */
const MAIN: Record<string, JSONContent> = {
  prose: {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Intro.1. one' }] },
      { type: 'paragraph', content: [{ type: 'text', text: '2. two' }] },
    ],
  },
  codeBlock: {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Intro.' }] },
      {
        type: 'codeBlock',
        attrs: { language: null },
        content: [{ type: 'text', text: 'before 1. one\n2. twoafter' }],
      },
    ],
  },
  inlineCode: {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Intro ' },
          { type: 'text', marks: [{ type: 'code' }], text: 'before 1. one' },
        ],
      },
      {
        type: 'paragraph',
        content: [
          { type: 'text', marks: [{ type: 'code' }], text: '2. twoafter' },
          { type: 'text', text: ' end.' },
        ],
      },
    ],
  },
  selectionWithCode: {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Intro1. one' }] },
      { type: 'paragraph', content: [{ type: 'text', text: '2. two text.' }] },
    ],
  },
  allWithCode: {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: '1. one' }] },
      { type: 'paragraph', content: [{ type: 'text', text: '2. two' }] },
    ],
  },
  paragraphBeforeFence: {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: '1. one' }] },
      { type: 'paragraph', content: [{ type: 'text', text: '2. two' }] },
      {
        type: 'codeBlock',
        attrs: { language: null },
        content: [{ type: 'text', text: '    x = 1' }],
      },
    ],
  },
};

/** Pastes `PASTE` as plain text over the selection that `select` returns. */
const paste = (
  source: string,
  select: (doc: PMNode) => { from: number; to: number } | 'all',
) => {
  const editor = new Editor({
    extensions: createMarkdownExtensions(),
    content: parseMarkdown(source),
  });
  const range = select(editor.state.doc);
  editor.view.dispatch(
    editor.state.tr.setSelection(
      range === 'all'
        ? new AllSelection(editor.state.doc)
        : TextSelection.create(editor.state.doc, range.from, range.to),
    ),
  );
  const event = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', {
    value: {
      getData: (type: string) => (type === 'text/plain' ? PASTE : ''),
      types: ['text/plain'],
    },
  });
  editor.view.dom.dispatchEvent(event);
  const doc = editor.getJSON();
  editor.destroy();
  return doc;
};

/** The position of the first node `at` accepts. */
const first = (doc: PMNode, at: (node: PMNode) => boolean) => {
  let position = -1;
  doc.descendants((node, pos) => {
    if (position < 0 && at(node)) {
      position = pos;
    }
  });
  return position;
};

const isParagraph = (node: PMNode) => node.type.name === 'paragraph';

describe('policy editor plain-text paste', () => {
  it('matches main in prose', () => {
    const doc = paste('Intro.\n', (doc) => {
      const at = first(doc, isParagraph) + 1 + 'Intro.'.length;
      return { from: at, to: at };
    });
    expect(doc).toEqual(MAIN['prose']);
  });

  it('matches main in a code block', () => {
    const doc = paste('Intro.\n\n```\nbefore after\n```\n', (doc) => {
      const at =
        first(doc, (node) => node.type.name === 'codeBlock') +
        1 +
        'before '.length;
      return { from: at, to: at };
    });
    expect(doc).toEqual(MAIN['codeBlock']);
  });

  it('matches main in inline code', () => {
    const doc = paste('Intro `before after` end.\n', (doc) => {
      const at =
        first(
          doc,
          (node) =>
            node.isText && node.marks.some((mark) => mark.type.name === 'code'),
        ) + 'before '.length;
      return { from: at, to: at };
    });
    expect(doc).toEqual(MAIN['inlineCode']);
  });

  it('matches main over a selection containing code', () => {
    const source = 'Intro `code` after text.\n';
    const doc = paste(source, (doc) => {
      const at = first(doc, isParagraph) + 1;
      return {
        from: at + 'Intro'.length,
        to: at + 'Intro code after'.length,
      };
    });
    expect(doc).toEqual(MAIN['selectionWithCode']);
    expect(paste(source, () => 'all')).toEqual(MAIN['allWithCode']);
  });

  it('matches main replacing a whole paragraph before a fenced code block', () => {
    const doc = paste('Intro.\n\n```\n    x = 1\n```\n', (doc) => {
      const at = first(doc, isParagraph) + 1;
      return { from: at, to: at + 'Intro.'.length };
    });
    expect(doc).toEqual(MAIN['paragraphBeforeFence']);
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
