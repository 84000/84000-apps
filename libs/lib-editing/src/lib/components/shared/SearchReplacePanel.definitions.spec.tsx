import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  getGlossaryDefinitions,
  replace,
  replaceInGlossaryDefinitions,
} from '@eightyfourthousand/client-graphql';
import type { SearchActionContext } from '@eightyfourthousand/lib-search';
import { useState } from 'react';

import { SearchReplacePanel } from './SearchReplacePanel';

jest.mock('@eightyfourthousand/client-graphql', () => ({
  createGraphQLClient: () => ({}),
  getGlossaryDefinitions: jest.fn(),
  replace: jest.fn(),
  replaceInGlossaryDefinitions: jest.fn(),
}));

const read = jest.mocked(getGlossaryDefinitions);
const replacePassages = jest.mocked(replace);
const replaceDefinitions = jest.mocked(replaceInGlossaryDefinitions);

const SAGE = {
  uuid: 'g1',
  name: 'sage',
  definition: '<p class="dharma">Knows dharma and <em>dharma</em>.</p>',
};
const LAW = { uuid: 'g2', name: 'law', definition: '<p>The dharma.</p>' };

const refreshSearch = jest.fn(async () => undefined);
const onPassages = jest.fn();
const onDefinitions = jest.fn();

/** The panel over a search for "dharma" that found it in these passages. */
const Harness = ({
  passages = ['p1'],
  useRegex = false,
  searching = false,
  searchFailed = false,
  query = 'dharma',
}: {
  passages?: string[];
  useRegex?: boolean;
  searching?: boolean;
  searchFailed?: boolean;
  query?: string;
}) => {
  const [index, setIndex] = useState(0);
  const found = passages.map((passageUuid) => ({
    type: 'passage' as const,
    passageUuid,
    start: 0,
    end: 6,
  }));
  const context = {
    searchQuery: query,
    useRegex,
    searching,
    searchFailed,
    passageOccurrences: found,
    passages: [],
    alignments: [],
    activeOccurrence: found[index],
    activeOccurrenceIndex: index,
    activePassageUuid: found[index]?.passageUuid,
    setActiveOccurrenceIndex: setIndex,
    setShouldScrollActiveOccurrence: jest.fn(),
    scrollActiveOccurrenceIntoView: jest.fn(),
    moveActiveOccurrence: (direction: string) =>
      setIndex((at) => at + (direction === 'next' ? 1 : -1)),
    refreshSearch,
  } as unknown as SearchActionContext;
  return (
    <SearchReplacePanel
      canReplace
      workUuid="w1"
      searchContext={context}
      onPassagesReplaced={onPassages}
      onDefinitionsReplaced={onDefinitions}
    />
  );
};

const button = (name: string) =>
  screen
    .getAllByRole('button', { name })
    .find((el) => !el.hasAttribute('aria-expanded')) as HTMLButtonElement;

const open = async (ui = <Harness />, replacement = 'law') => {
  render(ui);
  await userEvent.click(screen.getByRole('button', { expanded: false }));
  await waitFor(() => expect(screen.queryByText(/Reading/)).toBeNull());
  await userEvent.type(
    screen.getByPlaceholderText('Replace with...'),
    replacement,
  );
};

const next = () => userEvent.click(button('Next occurrence'));

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  read.mockResolvedValue([LAW, SAGE]);
  replacePassages.mockResolvedValue({
    success: true,
    replacedOccurrenceCount: 1,
    passages: [{ uuid: 'p1' }],
  } as never);
  replaceDefinitions.mockResolvedValue({
    success: true,
    stale: false,
    outcomeUnknown: false,
    replacedOccurrenceCount: 3,
    entries: [
      { uuid: 'g1', definition: '<p class="dharma">Knows law.</p>' },
      { uuid: 'g2', definition: '<p>The law.</p>' },
    ],
  });
});

afterEach(() => jest.restoreAllMocks());

describe('SearchReplacePanel over glossary definitions', () => {
  it('counts and steps through passages, then definitions', async () => {
    await open();
    screen.getByText('Occurrence 1 of 4 in p1');

    await next();
    screen.getByText('Occurrence 2 of 4 in the definition of law');
    await next();
    screen.getByText('Occurrence 3 of 4 in the definition of sage');
    await userEvent.keyboard('{ArrowUp}{ArrowUp}');
    screen.getByText('Occurrence 1 of 4 in p1');
  });

  it('replaces every occurrence in both, and shows it in the editor', async () => {
    await open();
    // Someone else has since taken the word out of the other entry.
    read.mockResolvedValue([{ ...LAW, definition: '<p>The law.</p>' }]);
    await userEvent.click(button('Replace all'));

    expect(replacePassages).toHaveBeenCalledWith(
      expect.objectContaining({ targetUuids: ['p1'] }),
    );
    expect(replaceDefinitions).toHaveBeenCalledWith({
      client: {},
      workUuid: 'w1',
      searchText: 'dharma',
      replaceText: 'law',
      occurrence: undefined,
    });
    expect(onPassages).toHaveBeenCalledWith([{ uuid: 'p1' }]);
    expect(onDefinitions).toHaveBeenCalledWith([
      { uuid: 'g1', definition: '<p class="dharma">Knows law.</p>' },
      { uuid: 'g2', definition: '<p>The law.</p>' },
    ]);
    screen.getByText('Occurrence 1 of 1 in p1');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('replaces only the active definition occurrence, then moves on', async () => {
    replaceDefinitions.mockResolvedValue({
      success: true,
      stale: false,
      outcomeUnknown: false,
      replacedOccurrenceCount: 1,
      entries: [{ uuid: 'g2', definition: '<p>The dharma dharma.</p>' }],
    });
    await open(<Harness passages={[]} />, 'dharma dharma');
    await userEvent.click(button('Replace'));

    expect(replacePassages).not.toHaveBeenCalled();
    expect(replaceDefinitions).toHaveBeenCalledWith(
      expect.objectContaining({
        occurrence: {
          entryUuid: 'g2',
          start: expect.any(Number),
          definition: LAW.definition,
        },
      }),
    );
    // Past both occurrences in the text just written.
    screen.getByText('Occurrence 3 of 4 in the definition of sage');
  });

  it('goes on to the definitions after the last passage', async () => {
    await open();
    await userEvent.click(button('Replace'));

    expect(replacePassages).toHaveBeenCalledTimes(1);
    screen.getByText(/of 4 in the definition of law/);
  });

  it('says a passage may have changed when no answer comes back', async () => {
    replacePassages.mockRejectedValue(new Error('Failed to fetch'));
    await open();
    await userEvent.click(button('Replace'));

    expect(screen.getByRole('alert').textContent).toBe(
      'Replace failed: Failed to fetch. The passage may have been changed all the same.',
    );
    expect(refreshSearch).toHaveBeenCalled();
  });

  it('starts a new search from its first occurrence, whatever finishes late', async () => {
    let answer: (value: unknown) => void = () => undefined;
    replaceDefinitions.mockReturnValue(
      new Promise((resolve) => (answer = resolve)) as never,
    );
    const { rerender } = render(<Harness passages={[]} />);
    await userEvent.click(screen.getByRole('button', { expanded: false }));
    await userEvent.click(button('Replace'));
    rerender(<Harness query="The" />);
    await act(async () =>
      answer({
        success: true,
        stale: false,
        outcomeUnknown: false,
        replacedOccurrenceCount: 1,
        entries: [{ uuid: 'g2', definition: '<p>The .</p>' }],
      }),
    );

    screen.getByText('Occurrence 1 of 2 in p1');
  });

  it('reads the definitions again when one changed meanwhile', async () => {
    replaceDefinitions.mockResolvedValue({
      success: false,
      error: 'stale',
      stale: true,
      outcomeUnknown: false,
      replacedOccurrenceCount: 0,
      entries: [],
    });
    await open(<Harness passages={[]} />);
    read.mockResolvedValue([SAGE]);
    await userEvent.click(button('Replace'));

    expect(screen.getByRole('alert').textContent).toMatch(
      /No glossary definition was changed.*someone else/,
    );
    screen.getByText('Occurrence 1 of 2 in the definition of sage');
    expect(onDefinitions).not.toHaveBeenCalled();
  });

  it('says what was already replaced when the definitions fail', async () => {
    replaceDefinitions.mockResolvedValue({
      success: false,
      error: 'timed out',
      stale: false,
      outcomeUnknown: false,
      replacedOccurrenceCount: 0,
      entries: [],
    });
    await open();
    await userEvent.click(button('Replace all'));

    expect(screen.getByRole('alert').textContent).toBe(
      'No glossary definition was changed: timed out. 1 occurrence in passages was already replaced.',
    );
  });

  it('stops at a failed passage, showing those already replaced', async () => {
    replacePassages
      .mockResolvedValueOnce({
        success: true,
        replacedOccurrenceCount: 200,
        passages: [{ uuid: 'p0' }],
      } as never)
      .mockResolvedValueOnce({ success: false, error: 'refused' } as never);
    await open(
      <Harness passages={Array.from({ length: 201 }, (_, i) => `p${i}`)} />,
    );
    await userEvent.click(button('Replace all'));

    expect(screen.getByRole('alert').textContent).toBe(
      'Replace failed: refused. 200 occurrences in passages were already replaced. No glossary definition was changed.',
    );
    expect(onPassages).toHaveBeenCalledWith([{ uuid: 'p0' }]);
    expect(replaceDefinitions).not.toHaveBeenCalled();
  });

  it('leaves definitions out of a regex search, and says so', async () => {
    await open(<Harness useRegex />);

    screen.getByText('Regex replace is applied to passages only.');
    screen.getByText('Occurrence 1 of 1 in p1');
    await userEvent.click(button('Replace all'));
    expect(read).not.toHaveBeenCalled();
    expect(replaceDefinitions).not.toHaveBeenCalled();
  });

  it('says that only passages are replaced when definitions cannot be read', async () => {
    read.mockResolvedValue(null);
    await open();

    expect(screen.getByRole('alert').textContent).toMatch(
      /could not be read, so only passages/,
    );
    await userEvent.click(button('Replace all'));
    expect(replacePassages).toHaveBeenCalled();
    expect(replaceDefinitions).not.toHaveBeenCalled();
  });

  it('waits for the definitions and the search before replacing all', async () => {
    let answer: (value: (typeof SAGE)[]) => void = () => undefined;
    read.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const { rerender } = render(<Harness />);
    await userEvent.click(screen.getByRole('button', { expanded: false }));
    expect(button('Replace all').disabled).toBe(true);
    await act(async () => answer([SAGE]));
    expect(button('Replace all').disabled).toBe(false);

    rerender(<Harness passages={[]} searchFailed />);
    expect(button('Replace all').disabled).toBe(true);

    rerender(<Harness searching />);
    expect(button('Replace all').disabled).toBe(true);
    expect(button('Replace').disabled).toBe(true);
  });
});
