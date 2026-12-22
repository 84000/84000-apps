import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TooltipProvider } from '@eightyfourthousand/design-system';
import type { InvalidLink, Work } from '@eightyfourthousand/data-access';
import { MentionsTable } from './MentionsTable';

const mockGetTaggedCommentWorks = jest.fn();
const mockGetTargetPublishedCounts = jest.fn();
const mockGetInvalidLinkReport = jest.fn();

jest.mock('@eightyfourthousand/client-graphql', () => ({
  ...jest.requireActual('@eightyfourthousand/client-graphql'),
  createGraphQLClient: () => ({}),
  getTaggedCommentWorks: (...args: unknown[]) =>
    mockGetTaggedCommentWorks(...args),
  getTargetPublishedCounts: (...args: unknown[]) =>
    mockGetTargetPublishedCounts(...args),
  getInvalidLinkReport: (...args: unknown[]) =>
    mockGetInvalidLinkReport(...args),
}));

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn() }),
  usePathname: () => '/translations/editor',
}));

const WORKS = [
  { uuid: 'w1', title: 'The Play in Full', toh: ['toh95'] },
  { uuid: 'w2', title: 'The Sūtra of Golden Light', toh: ['toh555'] },
] as unknown as Work[];

const LINK: InvalidLink = {
  annotationUuid: 'a1',
  annotationType: 'mention',
  work: { uuid: 'w2', toh: 'toh555', title: 'The Sūtra of Golden Light' },
  passageUuid: 'p1',
  passageLabel: '1.12',
  linkText: 'the Heap of Jewels',
  target: { linkType: 'passage', uuid: 'gone', toh: 'toh45', href: null },
  reason: 'missing-target',
};

type Json = Record<string, unknown>;

/** Answers each read, holding back the invalid-link check until released. */
const mockRoutes = (invalid: Json, counts: Json = { w1: 1 }) => {
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => (release = resolve));
  const calls: { refresh?: boolean }[] = [];
  mockGetTargetPublishedCounts.mockResolvedValue(counts);
  mockGetInvalidLinkReport.mockImplementation(
    async ({ refresh }: { refresh?: boolean }) => {
      calls.push({ refresh });
      await held;
      return invalid;
    },
  );
  return { release, calls };
};

const renderTable = () =>
  render(
    <TooltipProvider>
      <MentionsTable works={WORKS} />
    </TooltipProvider>,
  );

const rowNamed = (title: string) =>
  screen.getByText(title).closest('tr') as HTMLElement;

// Radix Select needs pointer capture and scrolling, which jsdom lacks.
beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => undefined;
  Element.prototype.releasePointerCapture = () => undefined;
  Element.prototype.scrollIntoView = () => undefined;
});

beforeEach(() => {
  mockGetTaggedCommentWorks.mockResolvedValue([
    { workUuid: 'w1', count: 2, latestAt: '2026-09-20T00:00:00Z' },
  ]);
});

describe('MentionsTable', () => {
  it('shows the other counts while the link check runs', async () => {
    const { release } = mockRoutes({
      links: [LINK],
      checked: 10,
      checkedAt: '2026-12-18T00:00:00Z',
    });
    renderTable();

    expect(await screen.findByText(/2 pending across 1 work/)).toBeTruthy();
    const row = rowNamed('The Play in Full');
    expect(within(row).getByText('1')).toBeTruthy();
    expect(within(row).getByLabelText('Checking links')).toBeTruthy();

    release();

    expect(
      await screen.findByRole('button', {
        name: 'Show invalid links in Toh 555',
      }),
    ).toBeTruthy();
    expect(within(rowNamed('The Play in Full')).getByText('0')).toBeTruthy();
  });

  it('shows a dash for each count whose read failed', async () => {
    mockRoutes({}).release();
    mockGetTargetPublishedCounts.mockResolvedValue(null);
    mockGetInvalidLinkReport.mockResolvedValue(null);
    renderTable();

    await screen.findByText(/2 pending across 1 work/);
    const row = rowNamed('The Play in Full');
    await waitFor(() => expect(within(row).getAllByText('—')).toHaveLength(2));
    expect(within(row).queryByLabelText('Checking links')).toBeNull();
  });

  it('lists a work’s invalid links in a dialog, each linking to its passage', async () => {
    mockRoutes({ links: [LINK], checked: 10, checkedAt: '' }).release();
    renderTable();

    await userEvent.click(
      await screen.findByRole('button', {
        name: 'Show invalid links in Toh 555',
      }),
    );

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('the Heap of Jewels')).toBeTruthy();
    expect(within(dialog).getByText('Passage in Toh 45')).toBeTruthy();
    expect(
      within(dialog).getByRole('link', { name: '1.12' }).getAttribute('href'),
    ).toBe('/entity/passage/p1');
  });

  it('runs the check again from the refresh control', async () => {
    const { release, calls } = mockRoutes({
      links: [],
      checked: 0,
      checkedAt: '',
    });
    release();
    renderTable();

    const refresh = await screen.findByRole('button', {
      name: 'Refresh invalid links',
    });
    await waitFor(() => expect(refresh.hasAttribute('disabled')).toBe(false));
    await userEvent.click(refresh);

    await waitFor(() => expect(calls).toContainEqual({ refresh: true }));
  });

  it('says so when no work passes the filter', async () => {
    mockRoutes({ links: [], checked: 0, checkedAt: '' }, {}).release();
    mockGetTaggedCommentWorks.mockResolvedValue([
      { workUuid: 'w2', count: 1, latestAt: '2026-09-20T00:00:00Z' },
    ]);
    renderTable();

    await screen.findByText(/1 pending across 1 work/);
    await userEvent.click(
      screen.getByRole('combobox', { name: 'Filter works' }),
    );
    await userEvent.click(
      await screen.findByRole('option', { name: 'Target published' }),
    );

    expect(
      await screen.findByText('No works with target published.'),
    ).toBeTruthy();
  });

  it('sorts by Toh number and by each count, both ways', async () => {
    const works = [
      ...WORKS,
      { uuid: 'w3', title: 'The Heap of Jewels', toh: ['toh8'] },
    ] as unknown as Work[];
    mockRoutes(
      { links: [LINK], checked: 10, checkedAt: '' },
      { w2: 1, w3: 3 },
    ).release();
    mockGetTaggedCommentWorks.mockResolvedValue(
      (
        [
          ['w1', 2],
          ['w2', 5],
          ['w3', 1],
        ] as const
      ).map(([workUuid, count]) => ({ workUuid, count, latestAt: '' })),
    );
    render(
      <TooltipProvider>
        <MentionsTable works={works} />
      </TooltipProvider>,
    );
    await screen.findByRole('button', {
      name: 'Show invalid links in Toh 555',
    });

    const order = () =>
      screen
        .getAllByRole('row')
        .slice(1)
        .map((row) => within(row).getAllByRole('cell')[0].textContent);
    const sortBy = async (name: string) => {
      await userEvent.click(screen.getByRole('button', { name }));
      return order();
    };
    const [w1, w2, w3] = [
      'The Play in Full',
      'The Sūtra of Golden Light',
      'The Heap of Jewels',
    ];

    expect(await sortBy('Toh')).toEqual([w3, w1, w2]);
    expect(await sortBy('Toh')).toEqual([w2, w1, w3]);
    expect(await sortBy('Pending')).toEqual([w3, w1, w2]);
    expect(await sortBy('Pending')).toEqual([w2, w1, w3]);
    expect(await sortBy('Target published')).toEqual([w1, w2, w3]);
    expect(await sortBy('Target published')).toEqual([w3, w2, w1]);
    expect((await sortBy('Invalid links'))[2]).toBe(w2);
    expect((await sortBy('Invalid links'))[0]).toBe(w2);
  });
});
