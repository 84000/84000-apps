import type { Editor } from '@tiptap/core';
import {
  checkMarkdownRoundTrip,
  markdownFormatOf,
  parseMarkdown,
  serializeMarkdown,
} from './markdown-codec';
import { mountMarkdown } from './markdown-editing.fixture';

const save = (editor: Editor, source: string) =>
  serializeMarkdown(editor.getJSON(), markdownFormatOf(source));

/** The node types in `source`'s document, depth first. */
const types = (source: string) => {
  const found: string[] = [];
  const walk = (node: { type?: string; content?: unknown[] }) => {
    if (node.type) found.push(node.type);
    node.content?.forEach((child) => walk(child as typeof node));
  };
  walk(parseMarkdown(source));
  return found;
};

/** Types `text` the way a keyboard does, so input rules run. */
const typeText = (editor: Editor, text: string) => {
  for (const char of text) {
    const { from, to } = editor.state.selection;
    const handled = editor.view.someProp('handleTextInput', (handle) =>
      handle(editor.view, from, to, char, () =>
        editor.state.tr.insertText(char, from, to),
      ),
    );
    if (!handled) {
      editor.view.dispatch(editor.state.tr.insertText(char, from, to));
    }
  }
};

describe('markdown task lists', () => {
  it.each([
    ['unchecked and checked', '- [ ] One\n- [x] Two\n'],
    [
      'bold, links and inline code',
      '- [ ] **Bold**, [a link](https://84000.co) and `code`\n',
    ],
    ['text that wraps', '- [ ] First line\n  wraps here\n- [x] Two\n'],
    ['nested in a task', '- [ ] One\n  - [x] Inner\n- [ ] Two\n'],
    ['under a bullet', '- Item\n  - [ ] One\n  - [x] Two\n- Next\n'],
    ['under a numbered item', '1. Step\n   - [ ] One\n   - [x] Two\n2. Next\n'],
    [
      'nested under a numbered item',
      '1. Step\n   - [ ] One\n     - [ ] Inner\n   - [x] Two\n',
    ],
    [
      'wrapping under a numbered item',
      '1. Step\n   - [ ] One\n     wraps\n   - [x] Two\n',
    ],
    ['between paragraphs', 'Before:\n\n- [ ] One\n\nAfter.\n'],
  ])('round-trip %s byte for byte', (_name, source) => {
    expect(checkMarkdownRoundTrip(source)).toMatchObject({
      ok: true,
      serialized: source,
    });
    expect(types(source)).toContain('taskItem');
  });

  it('reads sibling tasks under a numbered item as siblings', () => {
    const list = parseMarkdown('1. Step\n   - [ ] One\n   - [x] Two\n')
      .content?.[0].content?.[0].content?.[1];
    expect(list?.type).toBe('taskList');
    expect(list?.content?.map((item) => item.attrs?.['checked'])).toEqual([
      false,
      true,
    ]);
  });

  it.each([
    '- [1] note\n',
    '- [link](https://84000.co) text\n',
    '- [x](https://84000.co) a link named x\n',
    '- [ ]no space after\n',
  ])('keeps %j a bullet', (source) => {
    expect(checkMarkdownRoundTrip(source)).toMatchObject({
      ok: true,
      serialized: source,
    });
    expect(types(source)).not.toContain('taskItem');
  });

  it('toggles a checkbox, changing only its line', () => {
    const source = 'Intro.\n\n- [ ] One\n- [x] Two\n- [ ] Three\n';
    const editor = mountMarkdown(source);
    const boxes = editor.view.dom.querySelectorAll<HTMLInputElement>(
      'input[type=checkbox]',
    );
    expect([...boxes].map((box) => box.checked)).toEqual([false, true, false]);

    boxes[0].checked = true;
    boxes[0].dispatchEvent(new Event('change'));
    boxes[1].checked = false;
    boxes[1].dispatchEvent(new Event('change'));

    expect(save(editor, source)).toEqual({
      markdown: 'Intro.\n\n- [x] One\n- [ ] Two\n- [ ] Three\n',
      exact: true,
    });
    editor.destroy();
  });

  it.each([
    ['in an empty paragraph', '[ ] Task', '- [ ] Task\n'],
    ['after a bullet marker', '- [ ] Task', '- [ ] Task\n'],
    ['checked', '- [x] Done', '- [x] Done\n'],
  ])('starts a task list when typed %s', (_name, typed, expected) => {
    const editor = mountMarkdown('\n');
    editor.commands.focus('start');
    typeText(editor, typed);
    expect(save(editor, expected)).toEqual({
      markdown: expected,
      exact: true,
    });
    editor.destroy();
  });

  it('turns a bullet list into a task list when typed at an item start', () => {
    const editor = mountMarkdown('- One\n- Two\n');
    // The start of "Two": list, item, paragraph, then text.
    editor.commands.setTextSelection(
      editor.state.doc.content.size - 'Two'.length - 3,
    );
    typeText(editor, '[x] ');
    expect(save(editor, '\n').markdown).toBe('- [ ] One\n- [x] Two\n');
    editor.destroy();
  });

  it('leaves brackets typed mid-item as text', () => {
    const editor = mountMarkdown('- One\n');
    editor.commands.focus('end');
    typeText(editor, ' [ ] ');
    expect(types(save(editor, '\n').markdown)).not.toContain('taskItem');
    editor.destroy();
  });
});
