import type { JSONContent } from '@tiptap/core';

import { renderTranslationHTML } from '../../../reader/translation-html';
import {
  BLANK_PASSAGE_ATTRIBUTE,
  blankPassageRules,
  hasNoLabel,
  isBlankPassage,
} from './blank-passage';

const folio: JSONContent = {
  type: 'mention',
  attrs: {
    items: [
      {
        uuid: 'f1',
        entity: 'folio-1',
        linkType: 'folio',
        text: '[F.1.a]',
        isSameWork: true,
      },
    ],
  },
};

const passage = (label: string | null, content: JSONContent[]) => ({
  type: 'passage',
  attrs: { uuid: 'p1', label, sort: 1, type: 'translation' },
  content: [{ type: 'paragraph', content }],
});

const wrapperOf = (html: string) => {
  const host = document.createElement('div');
  host.innerHTML = html;
  return host.firstElementChild;
};

describe('hasNoLabel', () => {
  it.each([null, undefined, '', '   '])('treats %p as no label', (label) => {
    expect(hasNoLabel(label)).toBe(true);
  });

  it('treats any other text as a label', () => {
    expect(hasNoLabel('1.1')).toBe(false);
  });
});

describe('isBlankPassage', () => {
  it('is blank with no label and empty or whitespace text', () => {
    expect(isBlankPassage({ label: '', text: '' })).toBe(true);
    expect(isBlankPassage({ label: null, text: ' \n\t ' })).toBe(true);
  });

  it('is not blank with a label or with text', () => {
    expect(isBlankPassage({ label: '3.18', text: '' })).toBe(false);
    expect(isBlankPassage({ label: '', text: 'Homage' })).toBe(false);
  });
});

describe('blankPassageRules', () => {
  it('hides a blank passage by default and in focus mode, minus the Toh-hidden markup', () => {
    const rules = blankPassageRules('[data-toh]');
    expect(rules).toHaveLength(2);
    expect(rules[0]).toMatch(/^\[data-blank-passage\]:not\(:has\(/);
    expect(rules[1]).toMatch(/^\.focus-mode \[data-blank-passage\]/);
    rules.forEach((rule) => {
      expect(rule).toContain(':not([data-toh], [data-toh] *)');
      expect(rule).toContain('display: none');
    });
    // The Compare column and reference links show in every mode.
    rules.forEach((rule) => {
      expect(rule).toContain('.passage-compare-source:not(.hidden)');
      expect(rule).toContain('[data-passage-reference]');
    });
    // Focus mode hides folio and endnote markers, so neither keeps a passage.
    expect(rules[1]).toContain(".mention-link:not([entity-type='folio'])");
    expect(rules[1]).not.toContain('.end-note-link');
  });
});

describe('the reader markup of a passage', () => {
  it('marks an unlabelled passage that holds only markers', () => {
    const html = renderTranslationHTML({ content: [passage('', [folio])] });
    expect(wrapperOf(html ?? '')?.hasAttribute(BLANK_PASSAGE_ATTRIBUTE)).toBe(
      true,
    );
  });

  it('marks one whose text is whitespace', () => {
    const html = renderTranslationHTML({
      content: [passage(null, [folio, { type: 'text', text: '   ' }])],
    });
    expect(wrapperOf(html ?? '')?.hasAttribute(BLANK_PASSAGE_ATTRIBUTE)).toBe(
      true,
    );
  });

  it('does not mark a labelled passage, or one with text', () => {
    const labelled = renderTranslationHTML({
      content: [passage('3.18', [folio])],
    });
    const withText = renderTranslationHTML({
      content: [passage('', [folio, { type: 'text', text: 'Homage' }])],
    });
    expect(
      wrapperOf(labelled ?? '')?.hasAttribute(BLANK_PASSAGE_ATTRIBUTE),
    ).toBe(false);
    expect(
      wrapperOf(withText ?? '')?.hasAttribute(BLANK_PASSAGE_ATTRIBUTE),
    ).toBe(false);
  });
});
