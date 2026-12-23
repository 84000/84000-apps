import { plainText } from './plain-text';

describe('plainText', () => {
  it('drops tags and link targets and decodes entities', () => {
    expect(
      plainText(
        '<div class="word">pak&#7779;ika</div>\n<a href="bword://x">two</a> &amp; three',
        'h',
      ),
    ).toBe('pakṣika\ntwo & three');
  });

  it('treats line breaks in HTML as spacing and block tags as breaks', () => {
    expect(plainText('one\ntwo<BR>three', 'h')).toBe('one two\nthree');
    expect(plainText('one\ntwo<br/>three', 'm')).toBe('one\ntwo\nthree');
  });

  it("keeps the author's own angle brackets", () => {
    expect(plainText('the <yoga> here', 'm')).toBe('the <yoga> here');
    expect(plainText('ka < *b-ga <bdar) <BR>', 'h')).toBe('ka < *b-ga <bdar)');
  });

  it('drops tags an HTML writer added around a bracketed word', () => {
    expect(plainText('a <giri- n="">b</giri->', 'h')).toBe('a b');
  });

  it('is composed', () => {
    expect(plainText('pa\u0304dyam', 'm')).toBe('pādyam');
  });
});
