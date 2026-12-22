/**
 * @jest-environment jsdom
 */
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import { search } from '../data';
import type { SearchResults } from '../types';
import { SearchButton, type SearchActionContext } from './SearchButton';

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

  it('drops the answer to a search the user has typed past', async () => {
    let answerFirst: (results: SearchResults) => void = () => undefined;
    mockSearch
      .mockReturnValueOnce(new Promise((resolve) => (answerFirst = resolve)))
      .mockResolvedValue(emptyResults);
    let context: SearchActionContext | undefined;
    render(
      <SearchButton
        toh="toh44-45"
        workUuid="w-1"
        onResultSelected={jest.fn()}
        renderActions={(given) => {
          context = given;
          return null;
        }}
      />,
    );
    fireEvent.click(screen.getByRole('button'));
    const input = screen.getByPlaceholderText('Type to search...');
    fireEvent.change(input, { target: { value: 'first' } });
    await waitFor(() => expect(mockSearch).toHaveBeenCalledTimes(1));

    fireEvent.change(input, { target: { value: 'second' } });
    expect(context?.searching).toBe(true);
    await waitFor(() => expect(context?.searching).toBe(false));
    await act(async () =>
      answerFirst({
        ...emptyResults,
        passages: [{ uuid: 'p1' }] as SearchResults['passages'],
      }),
    );

    expect(context?.passages).toEqual([]);
    expect(context?.searching).toBe(false);
  });

  it('refreshes the search on screen for a replace the user has typed past', async () => {
    mockSearch.mockResolvedValue(emptyResults);
    let context: SearchActionContext | undefined;
    render(
      <SearchButton
        toh="toh44-45"
        workUuid="w-1"
        onResultSelected={jest.fn()}
        renderActions={(given) => {
          context = given;
          return null;
        }}
      />,
    );
    fireEvent.click(screen.getByRole('button'));
    const input = screen.getByPlaceholderText('Type to search...');
    fireEvent.change(input, { target: { value: 'first' } });
    await waitFor(() => expect(context?.searching).toBe(false));
    const refreshFirst = context?.refreshSearch;
    fireEvent.change(input, { target: { value: 'second' } });
    await waitFor(() => expect(mockSearch).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(context?.searching).toBe(false));
    expect(context?.searchQuery).toBe('second');

    mockSearch.mockClear();
    await act(async () => refreshFirst?.());

    expect(mockSearch).toHaveBeenCalledTimes(1);
    expect(mockSearch).toHaveBeenCalledWith(
      expect.objectContaining({ text: 'second' }),
    );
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
