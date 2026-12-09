import type { Editor } from '@tiptap/core';
import { checkMarkdownRoundTrip, saveMarkdown } from './markdown-codec';
import { mountMarkdown } from './markdown-editing.fixture';
import { formatMarkdown } from './markdown-format';

const written = (editor: Editor) => saveMarkdown(editor.getJSON());

/** The position just inside the end of the first text containing `text`. */
const endOf = (editor: Editor, text: string) => {
  let at = -1;
  editor.state.doc.descendants((node, pos) => {
    if (at === -1 && node.isText && node.text?.includes(text)) {
      at = pos + node.text.indexOf(text) + text.length;
    }
  });
  if (at === -1) {
    throw new Error(`no text ${text}`);
  }
  return at;
};

const LISTS = [
  '- A tight item',
  '- An item that wraps',
  '  onto a second line',
  '- A loose item',
  '',
  '  with a second paragraph.',
  '',
  '- An item with `a code span` and a nested list:',
  '  - Inner one',
  '  - Inner two',
  '',
  '9. Ninth',
  '10. Tenth, which wraps',
  '    under its marker',
  '',
  'Then:',
  '',
  '1. A loose numbered item',
  '',
  '   continued here.',
  '',
  '2. Next',
  '',
].join('\n');

const TASKS = [
  '- [ ] Open the draft, which wraps',
  '      onto a second line',
  '  - [x] A nested task',
  '- [x] Done',
  '',
].join('\n');

const INLINE = [
  '# Inline',
  '',
  'An _italic_, a **bold**, **_both_**, and a **bold with _italic_ inside**.',
  'A word*with*emphasis, 2 \\* 3, and \\_edge\\_ underscores.',
  'A backslash break\\',
  'and another backslash break\\',
  'then **`code`** and _`code`_ and ``a`b`` and `` `a ``.',
  "See [the guide](https://84000.co/guide 'The guide').",
  '',
].join('\n');

/** A code span that wraps. */
const CODE_WRAP = 'A `code span\nthat wraps` in a paragraph.\n';

/** Angle brackets, which Prettier writes with a backslash. */
const ANGLE = 'A \\<tag\\> in text.\n';

const NESTED_LOOSE = [
  '1. First',
  '2. Second',
  '   - Inner one',
  '',
  '   - Inner two',
  '',
].join('\n');

const TABLE_IN_ITEM = [
  '1. Compare the witnesses:',
  '',
  '   | Witness | Reading |',
  '   | ------- | ------- |',
  '   | D       | first   |',
  '',
  '2. Then decide.',
  '',
].join('\n');

/** The types from the root down to the first table, or null. */
const tablePath = (editor: Editor) => {
  let path: string[] | null = null;
  editor.state.doc.descendants((node, pos) => {
    if (!path && node.type.name === 'table') {
      const $pos = editor.state.doc.resolve(pos);
      path = Array.from(
        { length: $pos.depth + 1 },
        (_, d) => $pos.node(d).type.name,
      );
    }
  });
  return path;
};

const TABLE = [
  '| Term   | Rendering | Script |',
  '| :----- | --------: | :----: |',
  '| karman |    action |  藏文  |',
  '| a      |         b |   c    |',
  '| 📖     |         © |   ⌚   |',
  '| 👯🏻     |        🇯🇵 |   ❤️   |',
  '| 🏴󠁧󠁢󠁥󠁮󠁧󠁿     |        〰 |   ⎈️    |',
  '| 👨🏻‍🫯‍👨🏼     |         x |   y    |',
  '',
].join('\n');

describe('markdown in Prettier form', () => {
  // The fixtures below are Prettier's form for this version. A Prettier
  // upgrade must re-check them, and the saves they pin.
  it('is pinned to the Prettier these fixtures were written for', () => {
    expect(require('prettier/package.json').version).toBe('3.8.3');
  });

  it.each([
    ['lists', LISTS],
    ['task lists', TASKS],
    ['inline marks and escapes', INLINE],
    ['a table with wide characters', TABLE],
    ['a table inside a list item', TABLE_IN_ITEM],
  ])('opens %s rich and saves them byte for byte', async (_name, source) => {
    // The fixture is itself what Prettier writes.
    expect(await formatMarkdown(source)).toBe(source);
    expect(await checkMarkdownRoundTrip(source)).toMatchObject({
      ok: true,
      serialized: source,
    });
  });

  it('opens a loose nested list rich and saves it as is', async () => {
    expect(await formatMarkdown(NESTED_LOOSE)).toBe(NESTED_LOOSE);
    expect(await checkMarkdownRoundTrip(NESTED_LOOSE)).toMatchObject({
      ok: true,
      serialized: NESTED_LOOSE,
    });
  });

  it.each([
    ['a code span wrapped across lines', CODE_WRAP],
    [
      'a code span wrapped in a list item',
      `- An item with \`a span\nthat wraps\` inside.\n`,
    ],
    ['escaped angle brackets', ANGLE],
    ['an arrow and a bare angle', 'From --\\> to, and 1 < 2.\n'],
  ])('opens %s rich and saves it as is', async (_name, source) => {
    expect(await formatMarkdown(source)).toBe(source);
    expect(await checkMarkdownRoundTrip(source)).toMatchObject({
      ok: true,
      serialized: source,
    });
  });

  it('opens asterisk italic rich and writes it with underscores', async () => {
    const source = 'Keep *one* and a **bold *two* here**.\n';
    const result = await checkMarkdownRoundTrip(source);
    expect(result).toMatchObject({
      ok: true,
      serialized: 'Keep _one_ and a **bold _two_ here**.\n',
    });
    expect(await formatMarkdown(result.serialized ?? '')).toBe(
      result.serialized,
    );
  });

  it('opens bold and italic in one run rich', async () => {
    expect(await checkMarkdownRoundTrip('***one***\n')).toMatchObject({
      ok: true,
      serialized: '**_one_**\n',
    });
  });

  it('keeps an asterisk italic a word needs', async () => {
    const source = 'un*break*able\n';
    expect(await checkMarkdownRoundTrip(source)).toMatchObject({
      ok: true,
      serialized: source,
    });
  });

  describe('after an edit', () => {
    let editor: Editor | undefined;
    afterEach(() => {
      editor?.destroy();
      editor = undefined;
    });

    const expectPrettierForm = async () => {
      const result = await written(editor as Editor);
      expect(result.exact).toBe(true);
      expect(await formatMarkdown(result.markdown)).toBe(result.markdown);
      return result.markdown;
    };

    it('writes an added list item in Prettier form', async () => {
      editor = mountMarkdown(LISTS);
      editor.commands.setTextSelection(endOf(editor, 'A tight item'));
      editor.commands.splitListItem('listItem');
      editor.commands.insertContent('Added');
      const markdown = await expectPrettierForm();
      expect(markdown).toContain('- A tight item\n- Added\n- An item');
    });

    it('writes an added item after a loose one in Prettier form', async () => {
      editor = mountMarkdown(LISTS);
      editor.commands.setTextSelection(endOf(editor, 'continued here.'));
      editor.commands.splitListItem('listItem');
      editor.commands.insertContent('Added');
      await expectPrettierForm();
    });

    it('keeps a loose list inside a last item through an edit', async () => {
      editor = mountMarkdown(NESTED_LOOSE);
      editor.commands.setTextSelection(endOf(editor, 'First'));
      editor.commands.insertContent(' edited');
      const markdown = await expectPrettierForm();
      expect(markdown).toBe(NESTED_LOOSE.replace('First', 'First edited'));
    });

    it('keeps a table inside its list item through cell and row edits', async () => {
      editor = mountMarkdown(TABLE_IN_ITEM);
      expect(tablePath(editor)).toEqual(['doc', 'orderedList', 'listItem']);
      editor.commands.setTextSelection(endOf(editor, 'first'));
      editor.commands.insertContent(' edited');
      editor.commands.addRowAfter();
      editor.commands.goToNextCell();
      editor.commands.insertContent('K');
      editor.commands.goToNextCell();
      editor.commands.insertContent('second');
      const markdown = await expectPrettierForm();
      expect(markdown).toContain(
        '   | D       | first edited |\n   | K       | second       |\n',
      );
      const reopened = mountMarkdown(markdown);
      expect(tablePath(reopened)).toEqual(['doc', 'orderedList', 'listItem']);
      reopened.destroy();
    });

    it('writes added bold in Prettier form', async () => {
      editor = mountMarkdown(INLINE);
      const end = endOf(editor, 'A backslash');
      editor.commands.setTextSelection({ from: end - 9, to: end });
      editor.commands.toggleBold();
      const markdown = await expectPrettierForm();
      expect(markdown).toContain('A **backslash** break');
    });

    it('writes added italic beside a word in Prettier form', async () => {
      editor = mountMarkdown(INLINE);
      const end = endOf(editor, 'under');
      editor.commands.setTextSelection({ from: end - 5, to: end });
      editor.commands.toggleItalic();
      const markdown = await expectPrettierForm();
      expect(markdown).toContain('\\_edge\\_ *under*scores');
    });

    it('writes a widened table cell in Prettier form', async () => {
      editor = mountMarkdown(TABLE);
      editor.commands.setTextSelection(endOf(editor, 'action'));
      editor.commands.insertContent(' and result');
      const markdown = await expectPrettierForm();
      expect(markdown).toContain('| karman | action and result |  藏文  |');
    });

    it('writes an added table row in Prettier form', async () => {
      editor = mountMarkdown(TABLE);
      editor.commands.setTextSelection(endOf(editor, 'karman'));
      editor.commands.addRowAfter();
      editor.commands.goToNextCell();
      editor.commands.goToNextCell();
      for (const text of ['bodhicitta', 'mind', 'x']) {
        editor.commands.goToNextCell();
        editor.commands.insertContent(text);
      }
      const markdown = await expectPrettierForm();
      expect(markdown).toContain('| bodhicitta |      mind |   x    |');
    });

    it('writes a ticked task in Prettier form', async () => {
      editor = mountMarkdown(TASKS);
      const at = endOf(editor, 'Open the draft');
      const $at = editor.state.doc.resolve(at);
      const item = $at.before($at.depth - 1);
      editor.view.dispatch(
        editor.state.tr.setNodeAttribute(item, 'checked', true),
      );
      const markdown = await expectPrettierForm();
      expect(markdown.startsWith('- [x] Open the draft')).toBe(true);
    });

    it('stays exact while spaces are typed, which Prettier collapses', async () => {
      editor = mountMarkdown('Hello.\n');
      editor.commands.setTextSelection(endOf(editor, 'Hello.'));
      for (const typed of [' ', 'Two', ' ', ' ', 'spaces.', ' ']) {
        editor.commands.insertContent(typed);
        await expectPrettierForm();
      }
      expect(await expectPrettierForm()).toBe('Hello. Two spaces.\n');
    });

    it('stays exact when a loose list loses its last item', async () => {
      editor = mountMarkdown('- a\n- b\n\n- c\n');
      const from = endOf(editor, 'b');
      editor.commands.deleteRange({ from, to: endOf(editor, 'c') + 2 });
      expect(await expectPrettierForm()).toBe('- a\n- b\n');
    });

    it('escapes typed stars that Prettier would read as emphasis', async () => {
      editor = mountMarkdown('Sum:\n');
      editor.commands.setTextSelection(endOf(editor, 'Sum:'));
      editor.commands.insertContent(' 2 * 3 * 4');
      expect(await expectPrettierForm()).toBe('Sum: 2 \\* 3 \\* 4\n');
    });
  });

  describe('saves only what reads back the same in CommonMark', () => {
    const para = (text: string) => ({
      type: 'paragraph',
      content: [{ type: 'text', text }],
    });
    const item = (...content: object[]) => ({ type: 'listItem', content });
    const docOf = (...content: object[]) => ({ type: 'doc', content });

    it('drops leading spaces that would make an item code', async () => {
      const doc = docOf({
        type: 'orderedList',
        content: [item(para('    a'))],
      });
      expect(await saveMarkdown(doc)).toEqual({
        markdown: '1. a\n',
        exact: true,
      });
    });

    it('opens raw a wrapped code span whose next line starts a block', async () => {
      const source = '1. a `b\n   <b>\n   y` z\n';
      expect((await checkMarkdownRoundTrip(source)).ok).toBe(false);
    });

    it('saves angle-bracketed text that other markup forces escaping', async () => {
      expect(await saveMarkdown(docOf(para('2 * 3 * 4 <b>')))).toEqual({
        markdown: '2 \\* 3 \\* 4 \\<b\\>\n',
        exact: true,
      });
    });

    it('keeps a blank in a nested list from counting as the outer one', async () => {
      const inner = {
        type: 'bulletList',
        content: [
          item(para('b')),
          { ...item(para('c')), attrs: { spaced: true } },
        ],
      };
      const doc = docOf({
        type: 'bulletList',
        content: [item(para('a'), inner), item(para('d'))],
      });
      expect((await saveMarkdown(doc)).exact).toBe(true);
    });
  });
});
