import { renderTranslationHTML } from './translation-html';

describe('renderTranslationHTML', () => {
  it('closes a leaf element that is not void, so the text after it stays visible', () => {
    const html = renderTranslationHTML({
      content: [
        { type: 'audio', attrs: { src: 'https://example.com/a.mp3' } },
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'After the audio' }],
        },
      ],
    });

    const body = new DOMParser().parseFromString(html ?? '', 'text/html').body;
    const audio = body.querySelector('audio');
    expect(audio).not.toBeNull();
    expect(audio?.childNodes).toHaveLength(0);
    expect(body.querySelector('p')?.textContent).toBe('After the audio');
    expect(body.querySelector('audio p')).toBeNull();
  });

  it('leaves void elements self-closed', () => {
    const html = renderTranslationHTML({
      content: [
        { type: 'image', attrs: { src: 'https://example.com/a.png' } },
        { type: 'paragraph', content: [{ type: 'text', text: 'a/>b' }] },
      ],
    });

    expect(html).toMatch(/<img[^>]*\/>/);
    expect(html).not.toContain('</img>');
    expect(html).toContain('a/&gt;b');
  });

  describe('endnote markers inside a glossary term', () => {
    const glossary = (uuid: string) => ({
      type: 'glossaryInstance',
      attrs: { glossary: 'g-1', uuid },
    });
    const endNote = (location: 'start' | 'end') => ({
      type: 'endNoteLink',
      attrs: {
        notes: [{ uuid: 'n-1', endNote: 'e-1', label: '1.18', location }],
      },
    });
    const render = (content: unknown[]) => {
      const html = renderTranslationHTML({
        content: [{ type: 'paragraph', content: content as never }],
      });
      return new DOMParser().parseFromString(html ?? '', 'text/html').body;
    };

    it('keeps the marker out of the glossary span when the term ends with it', () => {
      const body = render([
        {
          type: 'text',
          text: 'dwelling in the wilderness',
          marks: [glossary('u-1'), endNote('end')],
        },
        { type: 'text', text: ' and more' },
      ]);

      const marker = body.querySelector('sup[type="endNoteLink"]');
      expect(marker?.textContent).toContain('18');
      expect(marker?.closest('.glossary-instance')).toBeNull();
      expect(body.querySelector('.glossary-instance')?.textContent).toBe(
        'dwelling in the wilderness',
      );
      // The reader opens the note from these attributes.
      expect(marker?.getAttribute('endNote')).toBe('e-1');
      expect(marker?.getAttribute('uuid')).toBe('n-1');
    });

    it('keeps a start marker out of the glossary span', () => {
      const body = render([
        {
          type: 'text',
          text: 'wilderness',
          marks: [glossary('u-1'), endNote('start')],
        },
      ]);

      const marker = body.querySelector('sup[type="endNoteLink"]');
      expect(marker?.closest('.glossary-instance')).toBeNull();
      expect(body.querySelector('.glossary-instance')?.textContent).toBe(
        'wilderness',
      );
    });

    it('stops the underline before a marker inside the term and resumes after it', () => {
      const body = render([
        {
          type: 'text',
          text: 'dwelling in',
          marks: [glossary('u-1'), endNote('end')],
        },
        { type: 'text', text: ' the wilderness', marks: [glossary('u-1')] },
      ]);

      const terms = [...body.querySelectorAll('.glossary-instance')];
      expect(terms.map((term) => term.textContent)).toEqual([
        'dwelling in',
        ' the wilderness',
      ]);
      // Hover and click both resolve the card from these attributes.
      for (const term of terms) {
        expect(term.getAttribute('type')).toBe('glossaryInstance');
        expect(term.getAttribute('glossary')).toBe('g-1');
        expect(term.getAttribute('uuid')).toBe('u-1');
      }
      const marker = body.querySelector('sup[type="endNoteLink"]');
      expect(marker?.closest('.glossary-instance')).toBeNull();
      // The marker sits between the two spans, after a word joiner.
      expect(body.querySelector('p')?.textContent).toBe(
        'dwelling in\u206018 the wilderness',
      );
    });
  });
});
