import { getSchema } from '@tiptap/core';
import {
  checkMarkdownRoundTrip,
  parseMarkdown,
  saveMarkdown,
  serializeMarkdown,
} from './markdown-codec';
import { createMarkdownExtensions } from './markdown-extensions';
import { mountMarkdown } from './markdown-editing.fixture';
import { doc, p, t } from './markdown-nodes.fixture';

/** The text of the first paragraph, each node with its marks. */
const marked = (source: string) =>
  parseMarkdown(source).content?.[0].content?.map((node) => [
    node.text,
    (node.marks ?? []).map((mark) => mark.type).sort(),
  ]);

describe('bold and italic on inline code', () => {
  it('keeps every mark of a code span', () => {
    expect(marked('**`x`**')).toEqual([['x', ['bold', 'code']]]);
    expect(marked('_`x`_')).toEqual([['x', ['code', 'italic']]]);
    expect(marked('**a `x` b**')).toEqual([
      ['a ', ['bold']],
      ['x', ['bold', 'code']],
      [' b', ['bold']],
    ]);
  });

  it.each([
    '**`x`**',
    '_`x`_',
    '**_`x`_**',
    '**a `x` b**',
    '_a `x` b_',
    '**a _b `x` c_ d**',
    '**`x`** and `y`',
    '**`a*b_c`** and _`__x__`_',
    '**``a`b``**',
  ])('round-trips %s byte for byte', async (line) => {
    const source = `${line}\n`;
    expect(await checkMarkdownRoundTrip(source)).toMatchObject({
      ok: true,
      serialized: source,
    });
  });

  it.each([
    ['*`x`*', '_`x`_'],
    ['***`x`***', '**_`x`_**'],
    ['*a `x` b*', '_a `x` b_'],
    ['__`x`__', '**`x`**'],
  ])('opens %s rich and saves it as %s', async (line, written) => {
    expect(await checkMarkdownRoundTrip(`${line}\n`)).toMatchObject({
      ok: true,
      serialized: `${written}\n`,
    });
  });

  it.each([
    [
      'bold ends inside',
      [t('x', ['bold', 'code']), t('y', ['code'])],
      '**`x`**`y`\n',
    ],
    [
      'bold starts inside',
      [t('x', ['code']), t('y', ['bold', 'code'])],
      '`x`**`y`**\n',
    ],
    [
      'italic in the middle',
      [t('x', ['code']), t('y', ['italic', 'code']), t('z', ['code'])],
      '`x`*`y`*`z`\n',
    ],
    [
      'bold starts after a space',
      [t('hello ', ['code']), t('world', ['bold', 'code'])],
      '`hello `**`world`**\n',
    ],
    [
      'bold ends before a space',
      [t('hello', ['bold', 'code']), t(' world', ['code'])],
      '**`hello`**` world`\n',
    ],
  ])('splits a code span where %s', (_, content, markdown) => {
    expect(serializeMarkdown(doc(p(...content)))).toEqual({
      markdown,
      exact: true,
    });
  });

  it('pads a split run that starts and ends with a space', () => {
    const content = [
      t('a', ['code']),
      t(' b ', ['bold', 'code']),
      t('c', ['code']),
    ];
    expect(serializeMarkdown(doc(p(...content)))).toEqual({
      markdown: '`a`**`  b  `**`c`\n',
      exact: true,
    });
  });

  it.each([
    ['a tab', ' \t ', '`a`**`  \t  `**`c`\n'],
    ['a nonbreaking space', ' \u00a0 ', '`a`**`  \u00a0  `**`c`\n'],
    ['only spaces', '  ', '`a`**`  `**`c`\n'],
  ])(
    'pads a split run around %s only as markdown strips',
    (_, run, markdown) => {
      const content = [
        t('a', ['code']),
        t(run, ['bold', 'code']),
        t('c', ['code']),
      ];
      expect(serializeMarkdown(doc(p(...content)))).toEqual({
        markdown,
        exact: true,
      });
    },
  );

  it('leaves the padding to upstream when the code ends in a backtick', () => {
    const content = [
      t('a', ['code']),
      t(' b ', ['bold', 'code']),
      t('c`', ['code']),
    ];
    expect(serializeMarkdown(doc(p(...content)))).toEqual({
      markdown: '`` a ``**``  b  ``**`` c` ``\n',
      exact: true,
    });
  });

  it('excludes every mark but bold and italic', () => {
    const { marks } = getSchema(createMarkdownExtensions());
    const code = marks['code'];
    const allowed = Object.values(marks)
      .filter((mark) => !code.excludes(mark))
      .map((mark) => mark.name)
      .sort();
    expect(allowed).toEqual(['bold', 'italic']);
  });
});

describe('formatting inline code in the rich editor', () => {
  const editing = (source: string) => {
    const editor = mountMarkdown(source);
    // The code span "x" in "a `x` b".
    editor.commands.setTextSelection({ from: 3, to: 4 });
    return editor;
  };
  const written = (editor: ReturnType<typeof mountMarkdown>) =>
    saveMarkdown(editor.getJSON());

  it.each([
    ['bold', 'toggleBold', 'a **`x`** b\n'],
    ['italic', 'toggleItalic', 'a _`x`_ b\n'],
  ] as const)(
    'keeps the code when %s is applied',
    async (_, command, markdown) => {
      const editor = editing('a `x` b\n');
      editor.commands[command]();
      expect(await written(editor)).toEqual({ markdown, exact: true });
      editor.commands[command]();
      expect(await written(editor)).toEqual({
        markdown: 'a `x` b\n',
        exact: true,
      });
      editor.destroy();
    },
  );

  it('keeps the emphasis when code is applied, and the code when removed', async () => {
    const editor = editing('a **x** b\n');
    editor.commands.toggleCode();
    expect((await written(editor)).markdown).toBe('a **`x`** b\n');
    editor.commands.toggleCode();
    expect((await written(editor)).markdown).toBe('a **x** b\n');
    editor.destroy();
  });

  it('keeps a table aligned when a split code span is its widest cell', async () => {
    const editor = mountMarkdown(
      '| Name | Note |\n| --- | --- |\n| `a b` | x |\n',
    );
    let at = -1;
    editor.state.doc.descendants((node, pos) => {
      if (node.text === 'a b') at = pos;
    });
    // "b" in the code span "a b".
    editor.commands.setTextSelection({ from: at + 2, to: at + 3 });
    editor.commands.toggleBold();
    const { markdown, exact } = await written(editor);
    expect(markdown).toBe(
      '| Name        | Note |\n| ----------- | ---- |\n| `a `**`b`** | x    |\n',
    );
    expect(exact).toBe(true);
    expect((await checkMarkdownRoundTrip(markdown)).ok).toBe(true);
    editor.destroy();
  });

  it('does not link a code span', async () => {
    const editor = editing('a `x` b\n');
    editor.commands.setLink({ href: 'https://e.co' });
    expect((await written(editor)).markdown).toBe('a `x` b\n');
    editor.destroy();
  });

  it('drops a link or strikethrough when code is applied', async () => {
    for (const source of ['a [x](https://e.co) b\n', 'a ~~x~~ b\n']) {
      const editor = editing(source);
      editor.commands.toggleCode();
      expect((await written(editor)).markdown).toBe('a `x` b\n');
      editor.destroy();
    }
  });
});
