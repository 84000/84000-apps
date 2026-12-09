import type { Editor } from '@tiptap/core';
import {
  checkMarkdownRoundTrip,
  parseMarkdown,
  saveMarkdown,
} from './markdown-codec';
import { mountMarkdown } from './markdown-editing.fixture';

const save = (editor: Editor) => saveMarkdown(editor.getJSON());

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
    ['text that wraps', '- [ ] First line\n      wraps here\n- [x] Two\n'],
    ['nested in a task', '- [ ] One\n  - [x] Inner\n- [ ] Two\n'],
    ['under a bullet', '- Item\n  - [ ] One\n  - [x] Two\n- Next\n'],
    ['under a numbered item', '1. Step\n   - [ ] One\n   - [x] Two\n2. Next\n'],
    [
      'nested under a numbered item',
      '1. Step\n   - [ ] One\n     - [ ] Inner\n   - [x] Two\n',
    ],
    [
      'wrapping under a numbered item',
      '1. Step\n   - [ ] One\n         wraps\n   - [x] Two\n',
    ],
    ['between paragraphs', 'Before:\n\n- [ ] One\n\nAfter.\n'],
  ])('round-trip %s byte for byte', async (_name, source) => {
    expect(await checkMarkdownRoundTrip(source)).toMatchObject({
      ok: true,
      serialized: source,
    });
    expect(types(source)).toContain('taskItem');
  });

  it('keeps the block after a task list under a numbered item', () => {
    const source = '1. Step\n   - [ ] One\n   - [x] Two\n     > Quoted\n';
    expect(types(source)).toContain('blockquote');
    expect(JSON.stringify(parseMarkdown(source))).toContain('Quoted');
  });

  it('leaves a task list alone for a bracketed line later in a code block', async () => {
    const source =
      '- [ ] One\n  ```\n    indented\n  ```\n\n```\n - [ ] example\n```\n';
    expect(await checkMarkdownRoundTrip(source)).toMatchObject({
      ok: true,
      serialized: source,
    });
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
  ])('keeps %j a bullet', async (source) => {
    expect(await checkMarkdownRoundTrip(source)).toMatchObject({
      ok: true,
      serialized: source,
    });
    expect(types(source)).not.toContain('taskItem');
  });

  it('toggles a checkbox, changing only its line', async () => {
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

    expect(await save(editor)).toEqual({
      markdown: 'Intro.\n\n- [x] One\n- [ ] Two\n- [ ] Three\n',
      exact: true,
    });
    editor.destroy();
  });

  it.each([
    ['in an empty paragraph', '[ ] Task', '- [ ] Task\n'],
    ['after a bullet marker', '- [ ] Task', '- [ ] Task\n'],
    ['checked', '- [x] Done', '- [x] Done\n'],
  ])('starts a task list when typed %s', async (_name, typed, expected) => {
    const editor = mountMarkdown('\n');
    editor.commands.focus('start');
    typeText(editor, typed);
    expect(await save(editor)).toEqual({
      markdown: expected,
      exact: true,
    });
    editor.destroy();
  });

  it('turns a bullet list into a task list when typed at an item start', async () => {
    const editor = mountMarkdown('- One\n- Two\n');
    // The start of "Two": list, item, paragraph, then text.
    editor.commands.setTextSelection(
      editor.state.doc.content.size - 'Two'.length - 3,
    );
    typeText(editor, '[x] ');
    expect((await save(editor)).markdown).toBe('- [ ] One\n- [x] Two\n');
    editor.destroy();
  });

  it('keeps nested checks when a parent list becomes a task list', async () => {
    const editor = mountMarkdown('- One\n  - [x] Done\n  - [ ] Open\n');
    editor.commands.setTextSelection(3);
    editor.commands.toggleTaskList();
    expect((await save(editor)).markdown).toBe(
      '- [ ] One\n  - [x] Done\n  - [ ] Open\n',
    );
    editor.destroy();
  });

  it.each(['[] ', '[(] '])(
    'leaves %j typed at a bullet start as text',
    async (typed) => {
      const editor = mountMarkdown('- One\n');
      editor.commands.setTextSelection(3);
      typeText(editor, typed);
      expect(types((await save(editor)).markdown)).not.toContain('taskItem');
      editor.destroy();
    },
  );

  it('disables checkboxes while the editor is not editable', () => {
    const editor = mountMarkdown('- [ ] One\n');
    const box = () =>
      editor.view.dom.querySelector('input[type=checkbox]') as HTMLInputElement;
    expect(box().disabled).toBe(false);
    editor.setEditable(false, false);
    expect(box().disabled).toBe(true);
    editor.setEditable(true, false);
    expect(box().disabled).toBe(false);
    editor.destroy();
  });

  it('leaves brackets typed mid-item as text', async () => {
    const editor = mountMarkdown('- One\n');
    editor.commands.focus('end');
    typeText(editor, ' [ ] ');
    expect(types((await save(editor)).markdown)).not.toContain('taskItem');
    editor.destroy();
  });
});
