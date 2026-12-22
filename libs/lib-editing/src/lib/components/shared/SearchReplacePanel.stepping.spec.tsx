import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { replace } from '@eightyfourthousand/client-graphql';
import { SearchButton } from '@eightyfourthousand/lib-search';

import { SearchReplacePanel } from './SearchReplacePanel';

jest.mock('@eightyfourthousand/client-graphql', () => ({
  createGraphQLClient: () => ({}),
  replace: jest.fn(),
}));

/** The passages the search and the replace work on, by label. */
let mockPassages: Record<string, string> = {};

// The search's own code runs; only the database behind it is stood in for.
jest.mock('@eightyfourthousand/data-access/ssr', () => ({
  createServerClient: async () => ({
    rpc: async (
      _name: string,
      args: { search_term: string; use_regex: boolean },
    ) => ({
      data: {
        passage_matches: [],
        bibliography_matches: [],
        glossary_matches: [],
        alignment_matches: Object.entries(mockPassages)
          .filter(([, english]) =>
            args.use_regex
              ? new RegExp(args.search_term, 'i').test(english)
              : english.includes(args.search_term),
          )
          .map(([label, english]) => ({
            passage_uuid: label,
            english_label: label,
            english,
            tibetan: '',
          })),
      },
      error: null,
    }),
  }),
}));

const replaceMock = jest.mocked(replace);

/** Replaces the match at the cursor, as the mutation does for one passage. */
replaceMock.mockImplementation(
  async ({ searchText, replaceText, targetUuids, cursorStart = 0 }) => {
    const [uuid] = targetUuids;
    const nothing = {
      success: true,
      passages: [],
      replacedOccurrenceCount: 0,
      updatedCount: 0,
      updatedAnnotationCount: 0,
      deletedAnnotationCount: 0,
      nextPassageUuid: null,
      nextOccurrenceStart: null,
    };
    // Replacing a search with itself changes nothing.
    if (searchText === replaceText) return nothing;
    const before = mockPassages[uuid];
    const at = before.indexOf(searchText, cursorStart);
    const after =
      before.slice(0, at) + replaceText + before.slice(at + searchText.length);
    mockPassages[uuid] = after;
    // With one target, the mutation's next match is in it: onwards, then round.
    const onwards = after.indexOf(searchText, at + replaceText.length);
    const next = onwards >= 0 ? onwards : after.indexOf(searchText);
    return {
      ...nothing,
      passages: [{ uuid }],
      replacedOccurrenceCount: 1,
      updatedCount: 1,
      nextPassageUuid: next >= 0 ? uuid : null,
      nextOccurrenceStart: next >= 0 ? next : null,
    };
  },
);

/** The action button, not the section's own "Replace" trigger. */
const button = (name: string) =>
  screen
    .getAllByRole('button', { name })
    .find((el) => !el.hasAttribute('aria-expanded')) as HTMLButtonElement;

const place = (text: string) => screen.findByText(`Occurrence ${text}`);

/** Searches, and opens Replace with a replacement typed in. */
const open = async (
  found: Record<string, string>,
  replacement: string,
  { query = 'dharma', regex = false } = {},
) => {
  mockPassages = { ...found };
  render(
    <SearchButton
      toh="toh1"
      workUuid="w1"
      onResultSelected={jest.fn()}
      renderActions={(searchContext) => (
        <SearchReplacePanel canReplace searchContext={searchContext} />
      )}
    />,
  );
  await userEvent.click(screen.getByRole('button'));
  if (regex) await userEvent.click(screen.getByTitle('Regex mode off'));
  fireEvent.change(screen.getByPlaceholderText('Type to search...'), {
    target: { value: query },
  });
  await userEvent.click(
    await screen.findByRole('button', { name: 'Replace', expanded: false }),
  );
  // Pasted in one go, to keep these quick when the whole suite is running.
  await userEvent.click(screen.getByPlaceholderText('Replace with...'));
  await userEvent.paste(replacement);
  await waitFor(() => expect(button('Replace').disabled).toBe(false));
};

/** Presses Replace and waits for the search to have been read again. */
const replaceOne = async () => {
  const sent = replaceMock.mock.calls.length;
  await userEvent.click(button('Replace'));
  await waitFor(() => expect(replaceMock).toHaveBeenCalledTimes(sent + 1));
  await waitFor(() => expect(screen.queryByText('Replacing…')).toBeNull());
};

const ringed = () =>
  document.querySelector('[data-search-result-active="true"]');

describe('SearchReplacePanel, replacing one match at a time', () => {
  beforeAll(() => {
    Element.prototype.scrollIntoView = jest.fn();
    window.matchMedia = jest.fn().mockReturnValue({
      matches: false,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    });
  });

  beforeEach(() => replaceMock.mockClear());

  it('visits one match in each of several passages in list order', async () => {
    await open({ p1: 'the dharma', p2: 'a dharma', p3: 'one dharma' }, 'law');

    await place('1 of 3 in p1');
    await replaceOne();
    await place('1 of 2 in p2');
    await replaceOne();
    await place('1 of 1 in p3');
    await replaceOne();

    expect(mockPassages).toEqual({ p1: 'the law', p2: 'a law', p3: 'one law' });
  });

  it('moves past the text just written when it holds the search text', async () => {
    await open({ p1: 'dharma', p2: 'dharma' }, 'true dharma');

    await replaceOne();
    await place('2 of 2 in p2');
    await replaceOne();

    expect(mockPassages).toEqual({ p1: 'true dharma', p2: 'true dharma' });
    // Nothing is further on, so the search starts round again.
    await place('1 of 2 in p1');
  });

  it('steps through the matches of one passage, then on', async () => {
    await open({ p1: 'dharma, dharma', p2: 'dharma' }, 'true dharma');

    await replaceOne();
    await place('2 of 3 in p1');
    await replaceOne();
    await place('3 of 3 in p2');

    expect(mockPassages.p1).toBe('true dharma, true dharma');
  });

  it('goes to the next passage after the last match in one with earlier matches', async () => {
    await open({ p1: 'dharma and dharma', p2: 'dharma' }, 'law');

    await userEvent.click(button('Next occurrence'));
    await place('2 of 3 in p1');
    await replaceOne();

    await place('2 of 2 in p2');
    expect(mockPassages.p1).toBe('dharma and law');
  });

  it('does not revisit its own text when the passage changed meanwhile', async () => {
    await open({ p1: 'dharma dharma' }, 'true dharma');
    // Someone else puts words in front of the matches after the search.
    mockPassages.p1 = 'other dharma dharma';

    await replaceOne();

    expect(mockPassages.p1).toBe('other true dharma dharma');
    await place('2 of 2 in p1');
    await replaceOne();
    expect(mockPassages.p1).toBe('other true dharma true dharma');
  });

  it('moves on when a regex replaced with itself changes nothing', async () => {
    await open({ p1: 'dharma dharma' }, '[d]harma', {
      query: '[d]harma',
      regex: true,
    });

    await replaceOne();

    await place('2 of 2 in p1');
  });

  it('rings a result whose active match starts the passage', async () => {
    await open({ p1: 'the dharma', p2: 'dharma first' }, 'law');

    expect(ringed()?.textContent).toContain('the dharma');
    await userEvent.click(button('Next occurrence'));

    await waitFor(() =>
      expect(ringed()?.textContent).toContain('dharma first'),
    );
  });
});
