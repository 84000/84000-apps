import { Editor } from '@tiptap/core';

import { commentHtmlFromDoc } from './comment-codec';
import { buildCommentEditorExtensions } from './comment-editor-extensions';

// See PassageStackController.spec.ts — the mention list reaches
// `data-access/ssr` through the shared barrel, which leaks these.
jest.mock('next/server', () => ({
  NextRequest: class {},
  NextResponse: class {},
}));
jest.mock('resend', () => ({ Resend: class {} }));

const items = (extra: Record<string, unknown> = {}) =>
  JSON.stringify([
    {
      uuid: 'm1',
      entity: 'w1',
      linkType: 'work',
      displayText: 'toh251',
      ...extra,
    },
  ]).replace(/"/g, '&quot;');

// As the shared node serializes it; `data-items` comes first.
const MENTION =
  `<span data-items="${items()}" class="mention-container" data-type="mention">` +
  '<a class="mention-link" type="mention" uuid="m1" entity="w1" entity-type="work" ' +
  'href="/entity/work/w1" target="_blank" rel="noreferrer noopener">toh251</a></span>';

const roundTrip = (html: string) => {
  const editor = new Editor({
    extensions: buildCommentEditorExtensions({
      placeholder: 'Reply…',
      handlers: () => ({ submit: () => undefined }),
    }),
    content: html,
  });
  try {
    return commentHtmlFromDoc(editor.state.doc);
  } finally {
    editor.destroy();
  }
};

describe('commentHtmlFromDoc', () => {
  it('writes paragraphs, breaks and a mention as the shared node does', () => {
    const html = `<p>Compare ${MENTION} here<br>next</p><p>Two</p>`;
    expect(roundTrip(html)).toBe(html);
  });

  it('keeps several mentions in order with the text between them', () => {
    const second = MENTION.replace(/m1/g, 'm2');
    const html = `<p>${MENTION}, then ${second}.</p>`;
    expect(roundTrip(html)).toBe(html);
  });

  it('writes a same-work mention with its entity link, not an in-page one', () => {
    const sameWork =
      `<span class="mention-container" data-type="mention" data-items="${items({
        linkType: 'passage',
        isSameWork: true,
        displayText: '1.50',
      })}"></span>`.replace('&quot;work&quot;', '&quot;passage&quot;');
    const out = roundTrip(`<p>See ${sameWork}</p>`);
    expect(out).toContain('href="/entity/passage/w1"');
    expect(out).not.toContain('isSameWork');
    expect(out).not.toContain('data-same-work');
  });

  it('drops empty paragraphs and the padding at each end', () => {
    expect(
      roundTrip('<p>  </p><p> One <br></p><p></p><p><br>Two  </p><p> </p>'),
    ).toBe('<p>One</p><p>Two</p>');
  });

  it('escapes what someone typed rather than reading it as markup', () => {
    expect(roundTrip('<p>a &lt; b &amp; &lt;script&gt;</p>')).toBe(
      '<p>a &lt; b &amp; &lt;script&gt;</p>',
    );
  });

  it('reads formatting it does not hold as text', () => {
    expect(
      roundTrip('<p><strong>bold</strong> <a href="https://x.test">x</a></p>'),
    ).toBe('<p>bold x</p>');
  });

  it('is empty for an empty or blank document', () => {
    expect(roundTrip('')).toBe('');
    expect(roundTrip('<p>   </p><p><br></p>')).toBe('');
  });
});
