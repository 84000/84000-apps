/**
 * @jest-environment jsdom
 */
import { render } from '@testing-library/react';

import type { PassageMatch } from '../types';
import { SearchResultsList } from './SearchResultsList';

const passage = (uuid: string): PassageMatch => ({
  type: 'passage',
  uuid,
  section: 'introduction',
  label: uuid,
  content: 'dharma and more',
});

const renderList = (activeOccurrenceStart?: number) =>
  render(
    <SearchResultsList
      activeOccurrenceStart={activeOccurrenceStart}
      activePassageUuid="p2"
      query="dharma"
      results={[passage('p1'), passage('p2')]}
      onCardClick={jest.fn()}
    />,
  ).container.querySelectorAll('[data-search-result-active="true"]');

describe('SearchResultsList', () => {
  beforeAll(() => {
    window.matchMedia = jest.fn().mockReturnValue({
      matches: false,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    });
  });

  it('rings the active passage when its match is at the first character', () => {
    const [ringed, ...others] = renderList(0);

    expect(ringed.textContent).toContain('p2');
    expect(others).toHaveLength(0);
  });

  it('rings nothing when there is no active match', () => {
    expect(renderList()).toHaveLength(0);
  });
});
