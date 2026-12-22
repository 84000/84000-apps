import { GLOSSARY_DEFINITION_ALLOWLIST, sanitizeHtml } from './sanitize';
import { findHtmlTextOccurrences, replaceHtmlText } from './text-occurrences';

const found = (html: string, searchText: string) => {
  const { text, occurrences } = findHtmlTextOccurrences(html, searchText);
  return occurrences.map(({ start, end }) => text.slice(start, end));
};

const replaced = (
  html: string,
  searchText: string,
  replaceText: string,
  start?: number,
) => replaceHtmlText({ html, searchText, replaceText, start }).html;

const MENTION =
  '<span data-items="[{&quot;displayText&quot;:&quot;verse&quot;}]" class="mention-container" data-type="mention"><a class="mention-link" href="#">verse</a></span>';

describe('findHtmlTextOccurrences', () => {
  it('finds exact, case-sensitive occurrences in the text only', () => {
    const html =
      '<p class="term"><!--term-->A term, a Term, <span data-term="term">term</span></p>';
    expect(found(html, 'term')).toEqual(['term', 'term']);
    expect(found(html, 'Term')).toEqual(['Term']);
    expect(found(html, 'span')).toEqual([]);
  });

  it('counts an entity as the character it stands for', () => {
    expect(found('<p>salt &amp; water</p>', 'salt & water')).toHaveLength(1);
    expect(found('<p>salt &amp; water</p>', 'amp')).toEqual([]);
    expect(found('<p>a&nbsp;b&#8212;c</p>', 'a\u00a0b—c')).toHaveLength(1);
  });

  it('finds an occurrence across inline markup but not across blocks', () => {
    expect(found('<p>nir<em>vāṇa</em></p>', 'nirvāṇa')).toHaveLength(1);
    expect(found('<p>nir</p><p>vāṇa</p>', 'nirvāṇa')).toEqual([]);
    expect(found('<p>nir<br>vāṇa</p>', 'nirvāṇa')).toEqual([]);
  });

  it('reads a self-closing element as empty', () => {
    expect(found('<p>a <ptr target="term"/>term</p>', 'term')).toHaveLength(1);
  });

  it("leaves a mention's label out", () => {
    const html = `<p>See ${MENTION}, a verse.</p>`;
    expect(found(html, 'verse')).toHaveLength(1);
    expect(found(html, 'See verse')).toEqual([]);
    expect(replaced(html, 'verse', 'stanza')).toBe(
      `<p>See ${MENTION}, a stanza.</p>`,
    );
  });

  it('counts from the first character of the text, whatever encloses it', () => {
    expect(
      findHtmlTextOccurrences('<div><p>one</p><p>two</p></div>', 'one'),
    ).toEqual({ text: 'one\ntwo\n', occurrences: [{ start: 0, end: 3 }] });
  });

  it('leaves out the space between blocks, not the space between mentions', () => {
    expect(found('<note> <p>a b</p> <p>c</p> </note>', ' ')).toHaveLength(1);
    expect(found(`<p>${MENTION} ${MENTION}</p>`, ' ')).toHaveLength(1);
  });

  it('finds nothing for an empty search', () => {
    expect(found('<p>term</p>', '')).toEqual([]);
  });
});

describe('replaceHtmlText', () => {
  it('replaces every occurrence and keeps the markup as it is', () => {
    expect(
      replaced(
        '<note type="definition"> <p class="a">One <em>one</em> &amp; one<ptr target="one"/></p> </note>',
        'one',
        'two',
      ),
    ).toBe(
      '<note type="definition"> <p class="a">One <em>two</em> &amp; two<ptr target="one"/></p> </note>',
    );
  });

  it('replaces only the occurrence at `start`', () => {
    const html = '<p>one one one</p>';
    const [, second] = findHtmlTextOccurrences(html, 'one').occurrences;
    expect(replaced(html, 'one', 'two', second.start)).toBe(
      '<p>one two one</p>',
    );
    expect(
      replaceHtmlText({
        html,
        searchText: 'one',
        replaceText: 'two',
        start: second.start + 1,
      }),
    ).toEqual({ html, replacementsApplied: 0 });
  });

  it('writes the replacement as text', () => {
    expect(replaced('<p>a &amp; b</p>', '&', '<b>&$&</b>')).toBe(
      '<p>a &lt;b&gt;&amp;$&amp;&lt;/b&gt; b</p>',
    );
  });

  it('replaces an occurrence split by markup as a whole', () => {
    expect(replaced('<p>the nir<em>vāṇa</em> of</p>', 'nirvāṇa', 'peace')).toBe(
      '<p>the peace<em></em> of</p>',
    );
    expect(replaced('<p><em>nir</em>vāṇa</p>', 'nirvāṇa', 'peace')).toBe(
      '<p><em>peace</em></p>',
    );
  });

  // The self-closing shapes stored definitions hold, as a save writes them.
  it.each([
    ['span', 'class="ref-pending" data-href="/entity/work/w1"'],
    ['span', 'class="ref-pending" data-href="/entity/work/w1" data-inst="F.1"'],
    ['span', 'class="foreign break text-sa" lang="sa-LATN"'],
    ['ptr', 'target="#UT22084-031-002-271"'],
    ['ref', 'rend="pending" target="http://read.84000.co/translation/x.html"'],
    ['ref', 'inst="F.38.b" rend="pending" target="http://read.84000.co/x"'],
    ['ref', 'target="http://read.84000.co/translation/x.html"'],
    ['cite', 'xml:lang="en"'],
  ])('keeps a self-closing <%s %s> empty and in place', (tag, attributes) => {
    const html = `<p>See one<${tag} ${attributes}/> and one.</p>`;
    expect(
      sanitizeHtml({
        html: replaced(html, 'one', 'two'),
        allowlist: GLOSSARY_DEFINITION_ALLOWLIST,
        trim: false,
      }),
    ).toBe(`<p>See two<${tag} ${attributes}></${tag}> and two.</p>`);
  });

  it('keeps the rest of an entity that stands for two characters', () => {
    expect(replaced('<p>&fjlig;ord</p>', 'f', 'X')).toBe('<p>Xjord</p>');
    expect(replaced('<p>&fjlig;ord</p>', 'jo', 'X')).toBe('<p>fXrd</p>');
  });

  it('does not search the text it wrote', () => {
    expect(replaced('<p>aa</p>', 'a', 'aa')).toBe('<p>aaaa</p>');
  });

  it('deletes with an empty replacement', () => {
    expect(replaced('<p>a very long</p>', ' very', '')).toBe('<p>a long</p>');
  });

  describe('beside a comment mark', () => {
    const mark = (text: string) =>
      `<span type="comment" comment="c1" uuid="m1">${text}</span>`;

    it('leaves the mark alone when its text is not touched', () => {
      expect(replaced(`<p>term ${mark('kept')} term</p>`, 'term', 'word')).toBe(
        `<p>word ${mark('kept')} word</p>`,
      );
    });

    it('replaces inside the mark', () => {
      expect(replaced(`<p>${mark('a term here')}</p>`, 'term', 'word')).toBe(
        `<p>${mark('a word here')}</p>`,
      );
    });

    it('leaves an occurrence that covers two marks alone', () => {
      const html = `<p>${mark('one')} ${mark('two')}</p>`;
      expect(found(html, 'one two')).toEqual([]);
      expect(replaced(html, 'one two', 'three')).toBe(html);
    });

    it.each([
      ['a', 'href="/n1"'],
      ['ref', 'target="#n1"'],
      ['span', 'type="glossaryInstance" glossary="g1"'],
    ])('keeps text in a link the occurrence covers: <%s %s>', (tag, attrs) => {
      expect(
        replaced(`<p>see <${tag} ${attrs}>n.1</${tag}></p>`, 'see n.1', 'n.2'),
      ).toBe(`<p><${tag} ${attrs}>n.2</${tag}></p>`);
    });

    it('keeps text in a mark the occurrence covers', () => {
      expect(replaced(`<p>a te${mark('r')}m</p>`, 'term', 'word')).toBe(
        `<p>a ${mark('word')}</p>`,
      );
    });
  });
});
