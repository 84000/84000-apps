import {
  editableCommentHtml,
  joinLegacyBlocks,
  linkifyCommentHtml,
  splitLegacyBlocks,
} from './comment-html';

const LEGACY =
  '<div hidden="" data-legacy-annotation-uuid="9d7a1c52-6c1e-4f43-9a55-0a4f1d1f3b21" ' +
  'data-legacy-content="&lt;ref target=&quot;/translation/toh3067.html&quot;&gt;F.138.b&lt;/ref&gt;"></div>';

describe('splitLegacyBlocks', () => {
  it('takes the hidden legacy block out of the body, verbatim', () => {
    expect(splitLegacyBlocks(`<p>F.138.b</p>${LEGACY}`)).toEqual({
      body: '<p>F.138.b</p>',
      legacy: LEGACY,
    });
  });

  it('finds a block whose attribute value holds a bare `>`', () => {
    const block =
      '<div hidden data-legacy-annotation-uuid="u" data-legacy-content="<ref>x</ref>"></div>';
    expect(splitLegacyBlocks(`<p>a</p>${block}`)).toEqual({
      body: '<p>a</p>',
      legacy: block,
    });
  });

  it('leaves a body without one alone', () => {
    expect(splitLegacyBlocks('<p>a</p><div>b</div>')).toEqual({
      body: '<p>a</p><div>b</div>',
      legacy: '',
    });
  });
});

describe('joinLegacyBlocks', () => {
  it('puts the blocks back last', () => {
    expect(joinLegacyBlocks('<p>a</p>', LEGACY)).toBe(`<p>a</p>${LEGACY}`);
  });

  it('sends nothing for an empty body, block or no block', () => {
    expect(joinLegacyBlocks('', LEGACY)).toBe('');
  });
});

describe('editableCommentHtml', () => {
  it('passes a body of paragraphs through', () => {
    expect(editableCommentHtml('<p>One<br />two</p><p>Three</p>')).toBe(
      '<p>One<br />two</p><p>Three</p>',
    );
  });

  it('reads a bare body: a blank line is a paragraph, a newline a break', () => {
    expect(editableCommentHtml('One\ntwo\r\n\r\nThree')).toBe(
      '<p>One<br>two</p><p>Three</p>',
    );
    expect(editableCommentHtml('Just text')).toBe('<p>Just text</p>');
  });

  it('needs no document, so a server render gets the same answer', () => {
    const doc = global.document;
    try {
      // @ts-expect-error -- standing in for a server render
      delete global.document;
      expect(editableCommentHtml('a\nb')).toBe('<p>a<br>b</p>');
      expect(splitLegacyBlocks(LEGACY).legacy).toBe(LEGACY);
    } finally {
      global.document = doc;
    }
  });
});

describe('linkifyCommentHtml', () => {
  const link = (url: string) =>
    `<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`;

  it('links an http or https URL, keeping its escaped query string', () => {
    const url = 'https://studio.test/e/1?toh=toh60&amp;left=open%3Atoc';
    expect(linkifyCommentHtml(`<p>See ${url} here</p>`)).toBe(
      `<p>See ${link(url)} here</p>`,
    );
    expect(linkifyCommentHtml('<p>http://a.test</p>')).toBe(
      `<p>${link('http://a.test')}</p>`,
    );
  });

  it('leaves sentence punctuation and unbalanced parentheses outside', () => {
    expect(linkifyCommentHtml('<p>(see https://a.test/x).</p>')).toBe(
      `<p>(see ${link('https://a.test/x')}).</p>`,
    );
    expect(linkifyCommentHtml('<p>https://w.test/Foo_(bar), ok</p>')).toBe(
      `<p>${link('https://w.test/Foo_(bar)')}, ok</p>`,
    );
    expect(linkifyCommentHtml('<p>https://a.test/?x=1&amp;.</p>')).toBe(
      `<p>${link('https://a.test/?x=1')}&amp;.</p>`,
    );
  });

  it('leaves closing quotes and unopened brackets outside', () => {
    expect(linkifyCommentHtml('<p>“see https://a.test/q”</p>')).toBe(
      `<p>“see ${link('https://a.test/q')}”</p>`,
    );
    expect(linkifyCommentHtml('<p>[https://a.test]</p>')).toBe(
      `<p>[${link('https://a.test')}]</p>`,
    );
    expect(linkifyCommentHtml('<p>https://a.test/[x]</p>')).toBe(
      `<p>${link('https://a.test/[x]')}</p>`,
    );
  });

  it('ends a URL at a break or an escaped bracket or quote', () => {
    expect(linkifyCommentHtml('<p>https://a.test<br />next</p>')).toBe(
      `<p>${link('https://a.test')}<br />next</p>`,
    );
    expect(
      linkifyCommentHtml('<p>&lt;a href=&quot;https://x.test&quot;&gt;</p>'),
    ).toBe(`<p>&lt;a href=&quot;${link('https://x.test')}&quot;&gt;</p>`);
  });

  it('links nothing that is not an http(s) URL', () => {
    for (const text of [
      'javascript:alert(1)',
      'mailto:a@b.test',
      'example.com',
      'xhttps://a.test',
      'https://',
    ]) {
      expect(linkifyCommentHtml(`<p>${text}</p>`)).toBe(`<p>${text}</p>`);
    }
  });

  it('leaves mention markup and attribute values alone', () => {
    const items =
      '[{&quot;uuid&quot;:&quot;m1&quot;,&quot;entity&quot;:&quot;w1&quot;,&quot;linkType&quot;:&quot;work&quot;,&quot;displayText&quot;:&quot;https://x.test&quot;}]';
    const mention =
      `<span class="mention-container" data-type="mention" data-items="${items}">` +
      '<a class="mention-link" type="mention" entity="w1" entity-type="work" href="/entity/work/w1">https://x.test</a></span>';
    const html = `<p>See ${mention} and https://y.test</p>${LEGACY}`;
    expect(linkifyCommentHtml(html)).toBe(
      `<p>See ${mention} and ${link('https://y.test')}</p>${LEGACY}`,
    );
  });
});
