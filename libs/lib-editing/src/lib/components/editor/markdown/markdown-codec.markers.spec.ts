import { checkMarkdownRoundTrip, serializeMarkdown } from './markdown-codec';
import { doc, node, p, t } from './markdown-nodes.fixture';

describe('markdown codec list markers', () => {
  it('escapes a letter or roman marker only where upstream would start a list', () => {
    const write = (text: string) => serializeMarkdown(doc(p(t(text))));
    expect(write('a) text').markdown).toBe('a\\) text');
    expect(write('iv. text').markdown).toBe('iv\\. text');
    expect(write('A. Scope').markdown).toBe('A\\. Scope');
    // Not a marker upstream: more than two letters and not a roman numeral,
    // mixed case, or no space. Each follows a marker, so its block is one
    // whose markers are escaped.
    for (const text of [
      'abc. y',
      'iiii. y',
      'vix. y',
      'Iv. y',
      'e.g. y',
      'Mr. y',
      'a)b',
    ]) {
      expect(write(`a) x\n${text}`)).toEqual({
        markdown: `a\\) x\n${text}`,
        exact: true,
      });
    }
  });

  it('keeps the bytes of a block escaped for something else', () => {
    // Not list starts upstream, so a letter marker there stays unescaped.
    for (const source of [
      '## II. Contact grant\\@x.org\n',
      'Write to grant\\@x.org and cite\nit. Then go.',
      '\\*n\\* *sutra*s. Then',
      '> \\*n\\*\n> b. y',
      '\\*n\\*  \na) y',
      '- it. \\*n\\*',
    ]) {
      expect(checkMarkdownRoundTrip(source)).toMatchObject({
        ok: true,
        serialized: source,
      });
    }
  });

  it('escapes a letter marker only in the block that needs it', () => {
    const heading = node('heading', [t('II. Contact grant@x.org')], {
      level: 2,
    });
    expect(serializeMarkdown(doc(heading, p(t('A. Scope')))).markdown).toBe(
      '## II. Contact grant\\@x.org\n\nA\\. Scope',
    );
  });

  it("keeps the two-space indent of an ordered item's later paragraphs", () => {
    for (const source of [
      '1. Step\n\n  Continued\n',
      '1. Step\n\n  Continued on\n  the next line\n',
      '1. Step\n2. Next\n\n  Continued on\n  the next line',
      '- Step\n\n  Continued on\n  the next line\n',
    ]) {
      expect(checkMarkdownRoundTrip(source)).toMatchObject({
        ok: true,
        serialized: source,
      });
    }
    const built = doc(
      node('orderedList', [
        node('listItem', [p(t('Step')), p(t('Continued on\nthe next line'))]),
      ]),
    );
    expect(serializeMarkdown(built)).toMatchObject({
      markdown: '1. Step\n\n  Continued on\n  the next line',
      exact: true,
    });
  });

  it('keeps text shaped like its own placeholder in an ordered item', () => {
    // What the list item writes in place of its first later paragraph.
    const line = '000';
    const item = (...paragraphs: string[]) =>
      doc(
        node('orderedList', [
          node(
            'listItem',
            paragraphs.map((x) => p(t(x))),
          ),
        ]),
      );
    expect(serializeMarkdown(item(`Step\n${line}`))).toEqual({
      markdown: `1. Step\n${line}`,
      exact: true,
    });
    expect(serializeMarkdown(item(`Step\n${line}`, 'Next'))).toEqual({
      markdown: `1. Step\n${line}\n\n  Next`,
      exact: true,
    });
  });
});
