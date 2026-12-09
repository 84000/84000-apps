import { getSchema } from '@tiptap/core';
import {
  checkMarkdownRoundTrip,
  parseMarkdown,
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
    '*`x`*',
    '***`x`***',
    '**a `x` b**',
    '*a `x` b*',
    '**a *b `x` c* d**',
    '**`x`** and `y`',
    '**`a*b_c`** and *`__x__`*',
    '**``a`b``**',
  ])('round-trips %s byte for byte', (line) => {
    const source = `${line}\n`;
    expect(checkMarkdownRoundTrip(source)).toMatchObject({
      ok: true,
      serialized: source,
    });
  });

  it.each([
    ['_`x`_', '*`x`*'],
    ['__`x`__', '**`x`**'],
    ['_a `x` b_', '*a `x` b*'],
    ['**_`x`_**', '***`x`***'],
  ])(
    'writes underscore emphasis %s as %s, as for any text',
    (line, written) => {
      expect(checkMarkdownRoundTrip(`${line}\n`)).toMatchObject({
        ok: false,
        reason: 'not-identical',
        serialized: `${written}\n`,
      });
    },
  );

  it.each([
    [
      'bold ends inside',
      [t('x', ['bold', 'code']), t('y', ['code'])],
      '**`x`**`y`',
    ],
    [
      'bold starts inside',
      [t('x', ['code']), t('y', ['bold', 'code'])],
      '`x`**`y`**',
    ],
    [
      'italic in the middle',
      [t('x', ['code']), t('y', ['italic', 'code']), t('z', ['code'])],
      '`x`*`y`*`z`',
    ],
    [
      'bold starts after a space',
      [t('hello ', ['code']), t('world', ['bold', 'code'])],
      '`hello `**`world`**',
    ],
    [
      'bold ends before a space',
      [t('hello', ['bold', 'code']), t(' world', ['code'])],
      '**`hello`**` world`',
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
      markdown: '`a`**`  b  `**`c`',
      exact: true,
    });
  });

  it.each([
    ['a tab', ' \t ', '`a`**`  \t  `**`c`'],
    ['a nonbreaking space', ' \u00a0 ', '`a`**`  \u00a0  `**`c`'],
    ['only spaces', '  ', '`a`**`  `**`c`'],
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
      markdown: '`` a ``**``  b  ``**`` c` ``',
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
    serializeMarkdown(editor.getJSON(), { endOfFile: '\n' });

  it.each([
    ['bold', 'toggleBold', 'a **`x`** b\n'],
    ['italic', 'toggleItalic', 'a *`x`* b\n'],
  ] as const)('keeps the code when %s is applied', (_, command, markdown) => {
    const editor = editing('a `x` b\n');
    editor.commands[command]();
    expect(written(editor)).toEqual({ markdown, exact: true });
    editor.commands[command]();
    expect(written(editor)).toEqual({ markdown: 'a `x` b\n', exact: true });
    editor.destroy();
  });

  it('keeps the emphasis when code is applied, and the code when removed', () => {
    const editor = editing('a **x** b\n');
    editor.commands.toggleCode();
    expect(written(editor).markdown).toBe('a **`x`** b\n');
    editor.commands.toggleCode();
    expect(written(editor).markdown).toBe('a **x** b\n');
    editor.destroy();
  });

  it('keeps a table aligned when a split code span is its widest cell', () => {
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
    const { markdown, exact } = written(editor);
    expect(markdown).toBe(
      '| Name        | Note |\n| ----------- | ---- |\n| `a `**`b`** | x    |\n',
    );
    expect(exact).toBe(true);
    expect(checkMarkdownRoundTrip(markdown).ok).toBe(true);
    editor.destroy();
  });

  it('does not link a code span', () => {
    const editor = editing('a `x` b\n');
    editor.commands.setLink({ href: 'https://e.co' });
    expect(written(editor).markdown).toBe('a `x` b\n');
    editor.destroy();
  });

  it('drops a link or strikethrough when code is applied', () => {
    for (const source of ['a [x](https://e.co) b\n', 'a ~~x~~ b\n']) {
      const editor = editing(source);
      editor.commands.toggleCode();
      expect(written(editor).markdown).toBe('a `x` b\n');
      editor.destroy();
    }
  });
});
