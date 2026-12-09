import { checkMarkdownRoundTrip, serializeMarkdown } from './markdown-codec';
import { doc, node, p, t } from './markdown-nodes.fixture';

describe('markdown codec list markers', () => {
  it('escapes a letter or roman marker only where upstream would start a list', () => {
    const write = (text: string) => serializeMarkdown(doc(p(t(text))));
    expect(write('a) text').markdown).toBe('a\\) text\n');
    expect(write('iv. text').markdown).toBe('iv\\. text\n');
    expect(write('A. Scope').markdown).toBe('A\\. Scope\n');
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
        markdown: `a\\) x\n${text}\n`,
        exact: true,
      });
    }
  });

  it('keeps the bytes of a block escaped for something else', async () => {
    // Not list starts upstream, so a letter marker there stays unescaped.
    for (const source of [
      '## II. Contact grant\\@x.org\n',
      'Write to grant\\@x.org and cite\nit. Then go.\n',
      '\\*n\\* *sutra*s. Then\n',
      '> \\*n\\*\n> b. y\n',
      '\\*n\\*\\\na) y\n',
      '- it. \\*n\\*\n',
    ]) {
      expect(await checkMarkdownRoundTrip(source)).toMatchObject({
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
      '## II. Contact grant\\@x.org\n\nA\\. Scope\n',
    );
  });

  it("indents an ordered item's later paragraphs to its marker width", async () => {
    for (const source of [
      '1. Step\n\n   Continued on\n   the next line\n',
      '1. Step\n2. Next\n\n   Continued on\n   the next line\n',
      '- Step\n\n  Continued on\n  the next line\n',
    ]) {
      expect(await checkMarkdownRoundTrip(source)).toMatchObject({
        ok: true,
        serialized: source,
      });
    }
  });
});
