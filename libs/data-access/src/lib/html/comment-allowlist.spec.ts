import {
  COMMENT_ALLOWLIST,
  MAX_COMMENT_MENTIONS,
  commentHasMention,
} from './comment-allowlist';
import { htmlHasText, sanitizeHtml, type HtmlAllowlist } from './sanitize';

const clean = (html: string) =>
  sanitizeHtml({ html, allowlist: COMMENT_ALLOWLIST });

const MENTION = '0b0e6a6e-6a4b-4f0b-9a52-3f5f2b6c1d01';
const WORK = '5c1f0d2e-8a3b-4c7d-9e6f-1a2b3c4d5e6f';
const OTHER = 'a7d4c2b1-3e5f-4a6b-8c9d-0e1f2a3b4c5d';

const attr = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

type Item = Record<string, unknown>;

const item = (overrides: Item = {}): Item => ({
  uuid: MENTION,
  entity: WORK,
  linkType: 'work',
  displayText: 'toh3887',
  ...overrides,
});

const link = (i: Item, extra = '') =>
  `<a class="mention-link" type="mention" uuid="${i['uuid']}" entity="${i['entity']}" ` +
  `entity-type="${i['linkType']}" href="/entity/${i['linkType']}/${i['entity']}" ` +
  `target="_blank" rel="noreferrer noopener"${extra}>${i['displayText']}</a>`;

/** A mention as the shared node serializes it. */
const mention = (
  items: Item[] = [item()],
  inner = items.map((i) => link(i)).join(''),
) =>
  `<span class="mention-container" data-type="mention" data-items="${attr(
    JSON.stringify(items),
  )}">${inner}</span>`;

describe('COMMENT_ALLOWLIST', () => {
  it('sanitizes a body without mentions exactly as before', () => {
    expect(clean('<p>One</p><p>Two<br />Three</p>')).toBe(
      '<p>One</p><p>Two<br />Three</p>',
    );
    expect(clean('<div><p>Kept</p></div>')).toBe('<p>Kept</p>');
    expect(
      clean('<p><span class="x">plain</span> <a href="/x">link</a></p>'),
    ).toBe('<p>plain link</p>');
  });

  it('keeps a mention as the shared node writes it', () => {
    const html = `<p>Compare ${mention()} for the opening.</p>`;
    expect(clean(html)).toBe(html);
    expect(commentHasMention(clean(html))).toBe(true);
  });

  it('keeps a mention of several items, one link per item', () => {
    const items = [
      item(),
      item({
        uuid: OTHER,
        entity: OTHER,
        linkType: 'folio',
        displayText: 'F.2.a',
        linkToh: 'toh251',
        isSameWork: true,
      }),
    ];
    const html = `<p>${mention(items)}</p>`;
    expect(clean(html)).toBe(html);
  });

  it('drops item fields the node does not store', () => {
    const html = clean(
      `<p>${mention([item({ extra: '<script>x</script>', toh: 'toh1' })])}</p>`,
    );
    expect(html).toBe(`<p>${mention()}</p>`);
  });

  it('rebuilds a link from its item, so it cannot point elsewhere', () => {
    const lying = link(item({ entity: OTHER })).replace(
      'href="/entity/work/',
      'onclick="steal()" style="color:red" href="/entity/work/',
    );
    expect(clean(`<p>${mention([item()], lying)}</p>`)).toBe(
      `<p>${mention()}</p>`,
    );
  });

  it('rebuilds a javascript: link from its item', () => {
    const inner =
      '<a href="javascript:alert(1)" class="mention-link">toh3887</a>';
    expect(clean(`<p>${mention([item()], inner)}</p>`)).toBe(
      `<p>${mention()}</p>`,
    );
  });

  it('unwraps links beyond the items, and anything nested in a mention', () => {
    const inner =
      link(item()) +
      '<a href="https://evil.example">extra</a>' +
      '<span data-type="mention" data-items="[]">nested</span>';
    expect(clean(`<p>${mention([item()], inner)}</p>`)).toBe(
      `<p>${mention([item()], link(item()) + 'extranested')}</p>`,
    );
  });

  it('unwraps markup inside a mention link', () => {
    const inner = link(item()).replace(
      '>toh3887<',
      '><em>toh</em><br /><span>3887</span><',
    );
    expect(clean(`<p>${mention([item()], inner)}</p>`)).toBe(
      `<p>${mention()}</p>`,
    );
  });

  it('drops a script inside a mention, content and all', () => {
    const inner = link(item()).replace(
      '>toh3887<',
      '>toh3887<script>alert(1)</script><',
    );
    expect(clean(`<p>${mention([item()], inner)}</p>`)).toBe(
      `<p>${mention()}</p>`,
    );
  });

  it.each([
    ['data-items that is not JSON', '<script>alert(1)</script>'],
    ['data-items that is not an array', JSON.stringify(item())],
    ['an empty array', '[]'],
    ['an entity that is not a uuid', JSON.stringify([item({ entity: 'x' })])],
    ['a uuid that is not a uuid', JSON.stringify([item({ uuid: '1' })])],
    ['an unknown link type', JSON.stringify([item({ linkType: 'chapter' })])],
    [
      'a javascript: link type',
      JSON.stringify([item({ linkType: 'javascript:alert(1)' })]),
    ],
    ['a label that is not text', JSON.stringify([item({ displayText: 7 })])],
    [
      'an oversized label',
      JSON.stringify([item({ displayText: 'x'.repeat(501) })]),
    ],
    ['an item that is not an object', JSON.stringify(['x'])],
  ])('keeps only the label of a mention with %s', (_name, items) => {
    const html =
      `<p>see <span class="mention-container" data-type="mention" data-items="${attr(items)}">` +
      `${link(item())}</span> here</p>`;
    expect(clean(html)).toBe('<p>see toh3887 here</p>');
  });

  it('keeps only the label of a span that is not a mention', () => {
    expect(
      clean(
        `<p><span data-items="${attr(JSON.stringify([item()]))}">${link(item())}</span></p>`,
      ),
    ).toBe('<p>toh3887</p>');
  });

  it(`stores at most ${MAX_COMMENT_MENTIONS} mention items`, () => {
    const many = Array.from({ length: MAX_COMMENT_MENTIONS }, () => mention());
    const html = `<p>${many.join(' ')} ${mention()}</p>`;
    const stored = clean(html);
    expect(stored).toBe(`<p>${many.join(' ')} toh3887</p>`);

    const oversized = Array.from({ length: MAX_COMMENT_MENTIONS + 1 }, () =>
      item(),
    );
    expect(clean(`<p>${mention(oversized)}</p>`)).toBe(
      `<p>${oversized.map(() => 'toh3887').join('')}</p>`,
    );
  });

  it('counts only the mention items it stores towards the cap', () => {
    const many = Array.from({ length: MAX_COMMENT_MENTIONS - 1 }, () =>
      mention(),
    );
    // Neither of these is stored, so neither takes a place under the cap.
    const legacy = `<div hidden data-legacy-annotation-uuid="${WORK}">${mention()}</div>`;
    const invalid = mention([item({ entity: 'x' })]);
    const html = `${legacy}<p>${invalid}${many.join(' ')} ${mention()}</p>`;
    expect(clean(html)).toBe(
      `<div hidden data-legacy-annotation-uuid="${WORK}"></div>` +
        `<p>toh3887${many.join(' ')} ${mention()}</p>`,
    );
  });

  it('closes each element under its own name after unwrapping others at its depth', () => {
    const legacy = `<div hidden data-legacy-annotation-uuid="${WORK}"><p><em>x</em></p></div>`;
    const html = `${legacy}<p>${mention()}</p><p><span>plain</span> ${mention()}</p>`;
    expect(clean(html)).toBe(
      `<div hidden data-legacy-annotation-uuid="${WORK}"></div>` +
        `<p>${mention()}</p><p>plain ${mention()}</p>`,
    );
  });

  it('keeps one item per link, dropping items no link shows', () => {
    const second = item({ uuid: OTHER, entity: OTHER, displayText: 'toh1' });
    const third = item({ uuid: WORK, entity: OTHER, displayText: 'toh2' });
    expect(
      clean(`<p>${mention([item(), second, third], link(item()))}</p>`),
    ).toBe(`<p>${mention([item()])}</p>`);
    expect(
      clean(`<p>${mention([item(), second], link(item()) + link(second))}</p>`),
    ).toBe(`<p>${mention([item(), second])}</p>`);
  });

  it('keeps only the text of a mention with no link', () => {
    expect(clean(`<p>a ${mention([item()], 'toh3887')} b</p>`)).toBe(
      '<p>a toh3887 b</p>',
    );
    expect(
      clean(`<p>a ${mention([item()], '<span>toh3887</span>')} b</p>`),
    ).toBe('<p>a toh3887 b</p>');
  });

  it('pairs links with their own mention when mentions are dropped around them', () => {
    // A dropped mention before a kept one must not shift the link counts.
    const kept = item({ uuid: OTHER, displayText: 'toh1' });
    const html =
      `<p>${mention([item({ linkType: 'chapter' })], link(item()) + link(item()))}` +
      ` ${mention([kept, item()], link(kept))}</p>`;
    expect(clean(html)).toBe(`<p>toh3887toh3887 ${mention([kept])}</p>`);
  });

  it('treats a body holding only a mention as not empty', () => {
    const stored = clean(`<p>${mention()}</p>`);
    expect(htmlHasText(stored) || commentHasMention(stored)).toBe(true);
    expect(
      commentHasMention(clean('<p>&lt;span data-type="mention"&gt;</p>')),
    ).toBe(false);
  });

  describe('time', () => {
    const PLAIN: HtmlAllowlist = { tags: ['p', 'br'], attributes: {} };
    const fastest = (run: () => void) => {
      let best = Infinity;
      for (let i = 0; i < 3; i += 1) {
        const start = performance.now();
        run();
        best = Math.min(best, performance.now() - start);
      }
      return best;
    };
    // Measured against the plain prose allowlist on the same body, so a slow
    // machine slows both. Unwrapping once cost time in proportion to the
    // output so far, which made these many times slower, and growing.
    const ratio = (html: string) =>
      fastest(() => clean(html)) /
      fastest(() => sanitizeHtml({ html, allowlist: PLAIN }));

    it('handles a deeply nested body about as fast as plain prose', () => {
      expect(ratio(`${'<span>'.repeat(30000)}x`)).toBeLessThan(6);
    }, 60000);

    it('handles a body of many elements to unwrap about as fast as plain prose', () => {
      expect(
        ratio(`<p>${'<span>word </span>'.repeat(50000)}</p>`),
      ).toBeLessThan(6);
    }, 60000);
  });

  describe('the legacy block', () => {
    const LEGACY_CONTENT =
      '&lt;ref target=&quot;/translation/toh3067.html&quot;&gt;F.138.b&lt;/ref&gt;';
    const LEGACY = `<div hidden data-legacy-annotation-uuid="${WORK}" data-legacy-content="${LEGACY_CONTENT}"></div>`;

    it('keeps it with its attribute values intact', () => {
      const html = `<p>F.138.b</p>${LEGACY}`;
      expect(clean(html)).toBe(html);
    });

    it('drops extra attributes and anything inside it', () => {
      const dressed = LEGACY.replace(
        '<div hidden',
        '<div onclick="steal()" style="display:block" class="x"',
      ).replace(
        '></div>',
        '><p>shown?</p><script>alert(1)</script><span data-type="mention">x</span></div>',
      );
      expect(clean(`<p>F.138.b</p>${dressed}`)).toBe(`<p>F.138.b</p>${LEGACY}`);
    });

    it('unwraps any other div', () => {
      expect(clean('<div hidden><p>Kept</p></div>')).toBe('<p>Kept</p>');
    });

    it('is not, alone, something to say', () => {
      const stored = clean(LEGACY);
      expect(htmlHasText(stored) || commentHasMention(stored)).toBe(false);
    });
  });
});
