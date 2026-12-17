/**
 * @jest-environment jsdom
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { search } from '../data';
import type { SearchResults } from '../types';
import { SearchButton } from './SearchButton';

jest.mock('../data', () => ({ search: jest.fn() }));

const mockSearch = search as jest.MockedFunction<typeof search>;

const emptyResults: SearchResults = {
  alignments: [],
  passages: [],
  bibliographies: [],
  glossaries: [],
};

const searchFor = (text: string) => {
  render(
    <SearchButton toh="toh44-45" workUuid="w-1" onResultSelected={jest.fn()} />,
  );
  fireEvent.click(screen.getByRole('button'));
  fireEvent.change(screen.getByPlaceholderText('Type to search...'), {
    target: { value: text },
  });
};

const spinner = () => document.querySelector('.animate-spin');

describe('SearchButton', () => {
  beforeEach(() => {
    mockSearch.mockReset();
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('says the search failed and stops the spinner when the action rejects', async () => {
    mockSearch.mockRejectedValue(new Error('Invalid Server Actions request.'));
    searchFor('samaya');

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Search failed. Please try again.',
    );
    expect(spinner()).toBeNull();
    expect(screen.queryByText('No results found.')).toBeNull();
  });

  it('says the search failed when the query returns nothing', async () => {
    mockSearch.mockResolvedValue(undefined);
    searchFor('samaya');

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(spinner()).toBeNull();
  });

  it('says there are no results when the search succeeds empty', async () => {
    mockSearch.mockResolvedValue(emptyResults);
    searchFor('samaya');

    expect(await screen.findByText('No results found.')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(spinner()).toBeNull();
  });

  it('shows neither message while the search is running', async () => {
    mockSearch.mockReturnValue(new Promise(() => undefined));
    searchFor('samaya');

    await waitFor(() => expect(mockSearch).toHaveBeenCalled());
    expect(spinner()).not.toBeNull();
    expect(screen.queryByText('No results found.')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
