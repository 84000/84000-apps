/**
 * @jest-environment jsdom
 */
import { render, screen } from '@testing-library/react';

import type { GlossaryMatch } from '../types';
import { GlossaryResult } from './GlossaryResult';

const match = (overrides: Partial<GlossaryMatch> = {}): GlossaryMatch => ({
  type: 'glossary',
  uuid: 'entry',
  content: 'bodhisattva',
  entry: {
    uuid: 'entry',
    authority: 'authority',
    workUuid: 'work',
    termNumber: 0,
    definition: '<p class="definition">A being set on awakening.</p>',
    names: {},
  },
  matches: [],
  ...overrides,
});

const marked = (container: HTMLElement) =>
  [...container.querySelectorAll('mark')].map((mark) => mark.textContent);

describe('GlossaryResult', () => {
  it('shows the Wylie name it matched, with its Tibetan', () => {
    const { container } = render(
      <GlossaryResult
        match={match({
          matches: [
            {
              field: 'name',
              glossaryUuid: 'wylie',
              language: 'Bo-Ltn',
              content: 'byang chub sems dpa’',
              tibetan: 'བྱང་ཆུབ་སེམས་དཔའ།',
            },
          ],
        })}
        query="བྱང་ཆུབ་"
      />,
    );

    expect(screen.getByText('Matched in Wylie')).toBeTruthy();
    expect(marked(container)).toEqual(['byang chub', 'བྱང་ཆུབ']);
  });

  it('names the alternative English and Sanskrit names apart from the main one', () => {
    render(
      <GlossaryResult
        match={match({
          matches: [
            {
              field: 'name',
              glossaryUuid: 'entry',
              language: 'en',
              termType: 'translationMain',
              content: 'bodhisattva',
            },
            {
              field: 'name',
              glossaryUuid: 'alt',
              language: 'en',
              termType: 'translationAlternative',
              content: 'bodhisattva great being',
            },
            {
              field: 'name',
              glossaryUuid: 'sa',
              language: 'Sa-Ltn',
              content: 'bodhisattva',
            },
          ],
        })}
        query="bodhisattva"
      />,
    );

    expect(
      screen.getByText('Matched in English, Alternative English, Sanskrit'),
    ).toBeTruthy();
    expect(screen.getByText('Alternative English')).toBeTruthy();
  });

  it('marks the query in a matched definition, ignoring accents', () => {
    const { container } = render(
      <GlossaryResult
        match={match({
          content: 'elder',
          entry: {
            ...match().entry,
            definition: '<p>A disciple of <i>Śāriputra</i>.</p>',
          },
          matches: [{ field: 'definition', glossaryUuid: 'entry' }],
        })}
        query="sariputra"
      />,
    );

    expect(screen.getByText('Matched in Definition')).toBeTruthy();
    expect(marked(container)).toEqual(['Śāriputra']);
  });

  it('keeps the accents of the main name it marks', () => {
    const { container } = render(
      <GlossaryResult match={match({ content: 'Śāriputra' })} query="sari" />,
    );
    expect(marked(container)).toEqual(['Śāri']);
  });
});
