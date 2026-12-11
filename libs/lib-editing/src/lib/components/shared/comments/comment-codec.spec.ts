import { getSchema } from '@tiptap/core';
import { DOMParser } from '@tiptap/pm/model';

import {
  buildCommentSchemaExtensions,
  commentHtmlFromDoc,
} from './comment-codec';

const schema = getSchema(buildCommentSchemaExtensions());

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

const roundTrip = (html: string) => {
  const container = document.createElement('div');
  container.innerHTML = html;
  return commentHtmlFromDoc(DOMParser.fromSchema(schema).parse(container));
};

describe('commentHtmlFromDoc', () => {
  it('writes a same-work mention with its entity link, not an in-page one', () => {
    const sameWork =
      `<span class="mention-container" data-type="mention" data-items="${items({
        linkType: 'passage',
        isSameWork: true,
        displayText: '1.50',
      })}"></span>`;
    const out = roundTrip(`<p>See ${sameWork}</p>`);
    expect(out).toContain('href="/entity/passage/w1"');
    expect(out).not.toContain('isSameWork');
    expect(out).not.toContain('data-same-work');
  });

  it('drops empty paragraphs and padding breaks/spaces at paragraph ends', () => {
    expect(
      roundTrip('<p>  </p><p> One <br></p><p></p><p><br>Two  </p><p> </p>'),
    ).toBe('<p>One</p><p>Two</p>');
    expect(roundTrip('<p>   </p><p><br></p>')).toBe('');
  });

  it('reads unsupported formatting as text and preserves escaped characters', () => {
    expect(
      roundTrip(
        '<p><strong>bold</strong> <a href="https://x.test">x</a> &lt; &amp;</p>',
      ),
    ).toBe('<p>bold x &lt; &amp;</p>');
  });
});
