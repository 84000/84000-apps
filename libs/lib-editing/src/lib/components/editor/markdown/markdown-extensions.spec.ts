import { Editor, type JSONContent } from '@tiptap/core';
import { checkMarkdownRoundTrip, parseMarkdown } from './markdown-codec';
import { createMarkdownExtensions } from './markdown-extensions';
import { pastePlainText } from '../paste.fixture';

describe('policy editor plain-text paste', () => {
  it('matches main in prose', () => {
    const editor = new Editor({
      extensions: createMarkdownExtensions(),
      content: parseMarkdown('Intro.\n'),
    });
    editor.commands.setTextSelection(1 + 'Intro.'.length);
    pastePlainText(editor, '1. one\n2. two');
    // Main's editor, recorded: the pasted lines stay paragraphs of text.
    expect(editor.getJSON()).toEqual({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'Intro.1. one' }],
        },
        { type: 'paragraph', content: [{ type: 'text', text: '2. two' }] },
      ],
    });
    editor.destroy();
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

  it('keeps the bytes of a typed list', async () => {
    for (const source of [
      'a. x\nb. y\n',
      'A. x\nB. y\n',
      'i. x\nii. y\n',
      'IV. four\nV. five\n',
    ]) {
      expect(await checkMarkdownRoundTrip(source)).toMatchObject({
        ok: true,
        serialized: source,
      });
    }
  });
});
