import { commentHtmlToPlainText } from './plain-text';

describe('commentHtmlToPlainText', () => {
  it('strips mention markup and preserves paragraph and line breaks', () => {
    const html =
      '<p><span class="mention-container" data-type="mention" data-items="[{&quot;entity&quot;:&quot;w1&quot;}]">' +
      '<a class="mention-link" type="mention" href="/entity/work/w1">Toh 3887</a></span></p>' +
      '<p>text: &quot;Reference Toh 3887&quot;<br>Second line</p>';

    expect(commentHtmlToPlainText(html)).toBe(
      'Toh 3887\ntext: "Reference Toh 3887"\nSecond line',
    );
  });

  it('drops hidden legacy annotation blocks', () => {
    const html =
      '<p>F.138.b</p>' +
      '<p><span class="mention-container" data-type="mention"><a href="/entity/folio/f1">Toh 3067, F.138.b</a></span></p>' +
      '<div hidden data-legacy-annotation-uuid="u1" data-legacy-content="[{&quot;href&quot;:&quot;/translation/toh3067.html&quot;}]">hidden text</div>';

    expect(commentHtmlToPlainText(html)).toBe('F.138.b\nToh 3067, F.138.b');
  });

  it('decodes HTML entities without double-decoding', () => {
    expect(
      commentHtmlToPlainText(
        '<p>a &amp; b &lt;c&gt; &#39;d&#39; &#x2014; &amp;lt;tag&amp;gt;&nbsp;ok</p>',
      ),
    ).toBe("a & b <c> 'd' \u2014 &lt;tag&gt; ok");
  });

  it('returns plain pre-HTML comment text unchanged, preserving angle brackets in prose', () => {
    expect(
      commentHtmlToPlainText('A < B and C > D — stored before HTML.'),
    ).toBe('A < B and C > D — stored before HTML.');
  });
});
