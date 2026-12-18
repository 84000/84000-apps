import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type {
  PassageComments,
  WorkCommentThreadEntry,
} from '@eightyfourthousand/client-graphql';
import type { CommentThread } from '@eightyfourthousand/data-access';
import { CommentsPanel } from './CommentsPanel';
import {
  stubComposerLayout,
  writeInComposer,
} from './comment-composer.fixture';

const mockGetPassageComments = jest.fn<Promise<PassageComments[]>, unknown[]>();
const mockGetBibliographyComments = jest.fn<
  Promise<PassageComments[]>,
  unknown[]
>();
const mockGetGlossaryComments = jest.fn<
  Promise<PassageComments[]>,
  unknown[]
>();
const mockGetWorkComments = jest.fn<Promise<PassageComments[]>, unknown[]>();
const mockCreateComment = jest.fn();
const mockDeleteCommentAnchor = jest.fn();
const mockResolveComment = jest.fn();
const mockReplyToComment = jest.fn();
const mockDeleteComment = jest.fn();
const mockSetCommentTags = jest.fn();
const mockGetWorkCommentThreads = jest.fn<
  Promise<WorkCommentThreadEntry[] | null>,
  unknown[]
>();

// See PassageStackController.spec.ts — the editor provider reaches
// `data-access/ssr` through two client barrels that leak it.
jest.mock('next/server', () => ({
  NextRequest: class {},
  NextResponse: class {},
}));
jest.mock('resend', () => ({ Resend: class {} }));

jest.mock('@eightyfourthousand/client-graphql', () => ({
  createGraphQLClient: () => ({}),
  BIBLIOGRAPHY_COMMENTS_TYPE: 'bibliography',
  GLOSSARY_COMMENTS_TYPE: 'glossary',
  WORK_COMMENTS_TYPE: 'work',
  getPassageComments: (...args: unknown[]) => mockGetPassageComments(...args),
  getBibliographyComments: (...args: unknown[]) =>
    mockGetBibliographyComments(...args),
  getGlossaryComments: (...args: unknown[]) => mockGetGlossaryComments(...args),
  getWorkComments: (...args: unknown[]) => mockGetWorkComments(...args),
  getCommentThread: jest.fn(),
  createComment: (...args: unknown[]) => mockCreateComment(...args),
  deleteCommentAnchor: (...args: unknown[]) => mockDeleteCommentAnchor(...args),
  replyToComment: (...args: unknown[]) => mockReplyToComment(...args),
  resolveComment: (...args: unknown[]) => mockResolveComment(...args),
  updateComment: jest.fn(),
  deleteComment: (...args: unknown[]) => mockDeleteComment(...args),
  setCommentTags: (...args: unknown[]) => mockSetCommentTags(...args),
  getWorkCommentThreads: (...args: unknown[]) =>
    mockGetWorkCommentThreads(...args),
}));

jest.mock('@eightyfourthousand/data-access', () => ({
  COMMENT_TAG_SUGGESTIONS: ['pending'],
  MAX_COMMENT_TAG_LENGTH: 40,
  normalizeCommentTag: (tag: string) =>
    tag.trim().replace(/\s+/g, ' ').toLowerCase() || null,
  createBrowserClient: () => ({}),
  getSession: async () => ({ user: { id: 'u1' } }),
}));

const mockRemoveCommentAnchors = jest.fn();
const mockEditorState: { readOnly: boolean } = { readOnly: false };
jest.mock('../../editor/EditorProvider', () => ({
  ...jest.requireActual('../../editor/EditorProvider'),
  useEditorState: () => ({
    removeCommentAnchors: mockRemoveCommentAnchors,
    readOnly: mockEditorState.readOnly,
  }),
}));

const mockSetFocusedComment = jest.fn();
const mockUpdatePanel = jest.fn();
const mockRequestEditorFor = jest.fn();
const mockNavigation: { focusedComment?: string } = {};
jest.mock('../NavigationProvider', () => ({
  useNavigation: () => ({
    commentsRevision: 0,
    focusedComment: mockNavigation.focusedComment,
    requestEditorFor: mockRequestEditorFor,
    setFocusedComment: mockSetFocusedComment,
    updatePanel: mockUpdatePanel,
  }),
}));

/** A thread as the work-wide read places it. */
const place = (
  threadUuid: string,
  overrides: Partial<WorkCommentThreadEntry> = {},
): WorkCommentThreadEntry => ({
  threadUuid,
  entityType: 'passage',
  entityUuid: 'p1',
  passageUuids: ['p1'],
  anchored: false,
  tags: [],
  ...overrides,
});

const thread = (
  uuid: string,
  overrides: Partial<CommentThread> = {},
): CommentThread => ({
  uuid,
  content: `body of ${uuid}`,
  author: { id: 'u1', displayName: 'Editor' },
  createdAt: '2026-09-01T00:00:00Z',
  updatedAt: '2026-09-01T00:00:00Z',
  tags: [],
  replies: [],
  replyCount: 0,
  ...overrides,
});

const page = ({
  anchored = [],
  unanchored = [],
}: Partial<
  Pick<PassageComments, 'anchored' | 'unanchored'>
>): PassageComments[] => [
  {
    passageUuid: 'p1',
    label: '1.1',
    type: 'translation',
    sort: 1,
    anchored,
    unanchored,
  },
];

const anchoredAt = (uuid: string, passageUuid: string, extra = {}) => ({
  thread: thread(uuid, extra),
  anchors: [{ uuid: `a-${uuid}`, passageUuid, start: 0, end: 4 }],
});

const anchorRules = () => {
  const el = document.getElementById(
    'comment-anchor-styles',
  ) as HTMLStyleElement | null;
  return [...(el?.sheet?.cssRules ?? [])].map((r) => r.cssText).join(' ');
};

/** A rendered comment anchor, as the mark view draws one. */
const markInText = (commentUuid: string) => {
  const anchor = document.createElement('span');
  anchor.setAttribute('type', 'comment');
  anchor.setAttribute('comment', commentUuid);
  document.body.appendChild(anchor);
  return anchor;
};

// On fake timers, findBy* and waitFor advance the clock themselves, so their
// waits are counted in timer steps rather than against a wall-clock budget that
// a loaded machine can use up. user-event waits between actions on the same
// clock, so it has to be told how to advance it.
let user: ReturnType<typeof userEvent.setup>;

beforeEach(() => {
  jest.useFakeTimers();
  user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
  jest.clearAllMocks();
  mockNavigation.focusedComment = undefined;
  mockEditorState.readOnly = false;
  Element.prototype.scrollIntoView = jest.fn();
  mockGetPassageComments.mockResolvedValue([]);
  mockGetBibliographyComments.mockResolvedValue([]);
  mockGetGlossaryComments.mockResolvedValue([]);
  mockGetWorkComments.mockResolvedValue([]);
  mockCreateComment.mockResolvedValue({
    success: true,
    comment: { uuid: 'created-1' },
  });
  mockDeleteCommentAnchor.mockResolvedValue({ success: true });
  mockDeleteComment.mockResolvedValue({ success: true, deletedUuids: [] });
  mockRequestEditorFor.mockResolvedValue(null);
  mockSetCommentTags.mockResolvedValue({ success: true });
  mockGetWorkCommentThreads.mockResolvedValue([place('t0')]);
  mockRemoveCommentAnchors.mockResolvedValue([]);
  document.body.innerHTML = '';
  window.history.replaceState(null, '', '/');
});

afterEach(() => jest.useRealTimers());

// Radix's Select needs pointer capture, which jsdom lacks.
beforeAll(() => {
  stubComposerLayout();
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => undefined;
  Element.prototype.releasePointerCapture = () => undefined;
});

/** Opens the filter, switches it to hide, and picks `tag`. */
const hideTag = async (
  user: ReturnType<typeof userEvent.setup>,
  tag: string,
) => {
  await user.click(screen.getByRole('button', { name: 'Filter by tag' }));
  await user.click(screen.getByRole('combobox', { name: 'Filter mode' }));
  await user.click(await screen.findByRole('option', { name: 'Hide' }));
  await user.click(screen.getByRole('button', { name: tag }));
};

describe('CommentsPanel', () => {
  it('shows a thread beside the passage it annotates', async () => {
    mockGetPassageComments.mockResolvedValue(
      page({
        anchored: [
          {
            thread: thread('t1'),
            anchors: [{ uuid: 'a1', passageUuid: 'p1', start: 0, end: 4 }],
          },
        ],
      }),
    );

    render(<CommentsPanel workUuid="w1" />);

    expect(await screen.findByText('body of t1')).toBeTruthy();
    expect(screen.getByText('1.1')).toBeTruthy();
  });

  it('keeps an unanchored thread reachable in its own section', async () => {
    // A thread outlives its anchor on purpose: an anchor can vanish from a
    // serialization gap as easily as from a deliberate unmark.
    mockGetPassageComments.mockResolvedValue(
      page({ unanchored: [thread('gone')] }),
    );

    render(<CommentsPanel workUuid="w1" />);

    expect(await screen.findByText('body of gone')).toBeTruthy();
    expect(
      screen.getByText(/Unanchored — no longer attached to any text/),
    ).toBeTruthy();
  });

  it('takes the mark off a resolved thread it is not listing, and puts it back', async () => {
    // The text and the panel say the same thing: a thread the panel is hiding
    // leaves no marking behind for someone to click.
    mockGetWorkCommentThreads.mockResolvedValue([
      place('done', { resolvedAt: '2026-09-02T00:00:00Z' }),
      place('live'),
    ]);
    mockGetPassageComments.mockResolvedValue(
      page({
        anchored: [
          {
            thread: thread('done', { resolvedAt: '2026-09-02T00:00:00Z' }),
            anchors: [{ uuid: 'a1', passageUuid: 'p1', start: 0, end: 4 }],
          },
          {
            thread: thread('live'),
            anchors: [{ uuid: 'a2', passageUuid: 'p1', start: 8, end: 12 }],
          },
        ],
      }),
    );

    render(<CommentsPanel workUuid="w1" />);
    await screen.findByText('body of live');

    expect(anchorRules()).toContain('[comment="done"]');
    expect(anchorRules()).not.toContain('[comment="live"]');

    await user.click(screen.getByRole('button', { name: 'Show 1 resolved' }));

    expect(anchorRules()).not.toContain('[comment="done"]');
  });

  it('keeps a focused resolved thread listed and marked', async () => {
    // A deep link to a resolved thread must not open an empty panel.
    mockNavigation.focusedComment = 'done';
    mockGetPassageComments.mockResolvedValue(
      page({
        anchored: [
          {
            thread: thread('done', { resolvedAt: '2026-09-02T00:00:00Z' }),
            anchors: [{ uuid: 'a1', passageUuid: 'p1', start: 0, end: 4 }],
          },
        ],
      }),
    );

    render(<CommentsPanel workUuid="w1" />);

    expect(await screen.findByText('body of done')).toBeTruthy();
    expect(anchorRules()).not.toContain('background-color: transparent');
  });

  it('hides resolved threads until asked for them', async () => {
    mockGetWorkCommentThreads.mockResolvedValue([
      place('done', { resolvedAt: '2026-09-02T00:00:00Z' }),
    ]);
    mockGetPassageComments.mockResolvedValue(
      page({
        anchored: [
          {
            thread: thread('done', {
              resolvedAt: '2026-09-02T00:00:00Z',
              resolvedBy: { id: 'u2', displayName: 'Reviewer' },
            }),
            anchors: [{ uuid: 'a1', passageUuid: 'p1', start: 0, end: 4 }],
          },
        ],
      }),
    );

    render(<CommentsPanel workUuid="w1" />);

    const toggle = await screen.findByRole('button', {
      name: 'Show 1 resolved',
    });
    expect(screen.queryByText('body of done')).toBeNull();

    await user.click(toggle);

    expect(screen.getByText('body of done')).toBeTruthy();
  });

  it('brings the thread a mark click focused into view', async () => {
    mockNavigation.focusedComment = 't1';
    mockGetPassageComments.mockResolvedValue(
      page({
        anchored: [
          {
            thread: thread('t1'),
            anchors: [{ uuid: 'a1', passageUuid: 'p1', start: 0, end: 4 }],
          },
        ],
      }),
    );

    render(<CommentsPanel workUuid="w1" />);
    await screen.findByText('body of t1');

    await waitFor(() =>
      expect(Element.prototype.scrollIntoView).toHaveBeenCalled(),
    );
  });

  it('reports how many places a thread is anchored in', async () => {
    // A cross-passage selection or a split inside a commented range mints a
    // second anchor on one thread.
    mockGetPassageComments.mockResolvedValue(
      page({
        anchored: [
          {
            thread: thread('t1'),
            anchors: [
              { uuid: 'a1', passageUuid: 'p1', start: 0, end: 4 },
              { uuid: 'a2', passageUuid: 'p1', start: 20, end: 24 },
            ],
          },
        ],
      }),
    );

    render(<CommentsPanel workUuid="w1" />);

    expect(await screen.findByText('2 places')).toBeTruthy();
  });

  it('offers one reply box per thread, however deep the thread is', async () => {
    const deep = thread('root', {
      replyCount: 1,
      replies: [thread('r1', { replyCount: 1, replies: [thread('r2')] })],
    });
    mockGetPassageComments.mockResolvedValue(
      page({
        anchored: [
          {
            thread: deep,
            anchors: [{ uuid: 'a1', passageUuid: 'p1', start: 0, end: 4 }],
          },
        ],
      }),
    );

    render(<CommentsPanel workUuid="w1" />);
    await screen.findByText('body of root');

    // Every comment is shown; only the thread gets a reply box.
    expect(screen.getByText('body of r1')).toBeTruthy();
    expect(screen.getByText('body of r2')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Reply' })).toHaveLength(1);
  });

  it('files a reply against the thread root rather than the last entry', async () => {
    // A read nests two levels by default, so chaining would truncate an
    // ordinary conversation on every load.
    const deep = thread('root', { replies: [thread('r1')], replyCount: 1 });
    mockGetPassageComments.mockResolvedValue(
      page({
        anchored: [
          {
            thread: deep,
            anchors: [{ uuid: 'a1', passageUuid: 'p1', start: 0, end: 4 }],
          },
        ],
      }),
    );
    mockReplyToComment.mockResolvedValue({ success: true });

    render(<CommentsPanel workUuid="w1" />);
    await screen.findByText('body of root');

    await user.click(screen.getByRole('button', { name: 'Reply' }));
    await writeInComposer('Noted.', 'Reply…');
    await user.click(screen.getByRole('button', { name: 'Reply' }));

    // The composer emits a fragment: a comment is stored as HTML.
    expect(mockReplyToComment).toHaveBeenCalledWith(
      expect.objectContaining({ parentUuid: 'root', content: '<p>Noted.</p>' }),
    );
  });

  it('lists a bibliography entry thread and navigates to the entry', async () => {
    mockGetBibliographyComments.mockResolvedValue([
      {
        passageUuid: 'b1',
        label: '1.2',
        type: 'bibliography',
        sort: 0,
        anchored: [
          {
            thread: thread('t1'),
            anchors: [{ uuid: 'a1', passageUuid: 'b1', start: 0, end: 4 }],
          },
        ],
        unanchored: [],
      },
    ]);

    render(<CommentsPanel workUuid="w1" />);
    await user.click(await screen.findByText('body of t1'));

    expect(mockGetBibliographyComments).toHaveBeenCalledWith(
      expect.objectContaining({ workUuid: 'w1' }),
    );
    expect(screen.getByText('Bibliography 1.2')).toBeTruthy();
    expect(mockUpdatePanel).toHaveBeenCalledWith({
      name: 'right',
      state: { open: true, tab: 'bibliography', hash: 'b1' },
    });
  });

  it('lists a glossary entry thread and navigates to the entry', async () => {
    mockGetGlossaryComments.mockResolvedValue([
      {
        passageUuid: 'g1',
        label: 'Indra',
        type: 'glossary',
        sort: 0,
        anchored: [{ thread: thread('t1'), anchors: [] }],
        unanchored: [],
      },
    ]);

    render(<CommentsPanel workUuid="w1" />);
    await user.click(await screen.findByText('body of t1'));

    expect(mockGetGlossaryComments).toHaveBeenCalledWith(
      expect.objectContaining({ workUuid: 'w1' }),
    );
    expect(screen.getByText('Glossary Indra')).toBeTruthy();
    expect(screen.queryByText(/Unanchored/)).toBeNull();
    expect(mockSetFocusedComment).toHaveBeenCalledWith('t1');
    expect(mockUpdatePanel).toHaveBeenCalledWith({
      name: 'right',
      state: { open: true, tab: 'glossary', hash: 'g1' },
    });
  });

  it('lists the tagged bibliography threads under a tag filter', async () => {
    window.history.replaceState(null, '', '/?commentTag=pending');
    mockGetWorkCommentThreads.mockResolvedValue([
      place('t1', {
        entityType: 'bibliography',
        entityUuid: 'b1',
        passageUuids: [],
        tags: ['pending'],
      }),
      place('t2', {
        entityType: 'bibliography',
        entityUuid: 'b1',
        passageUuids: [],
      }),
    ]);
    mockGetBibliographyComments.mockResolvedValue([
      {
        passageUuid: 'b1',
        label: '1.2',
        type: 'bibliography',
        sort: 0,
        anchored: [
          {
            thread: thread('t1', { tags: ['pending'] }),
            anchors: [{ uuid: 'a1', passageUuid: 'b1', start: 0, end: 4 }],
          },
          {
            thread: thread('t2'),
            anchors: [{ uuid: 'a2', passageUuid: 'b1', start: 6, end: 9 }],
          },
        ],
        unanchored: [],
      },
    ]);

    render(<CommentsPanel workUuid="w1" />);

    expect(await screen.findByText('body of t1')).toBeTruthy();
    expect(screen.queryByText('body of t2')).toBeNull();
  });

  it('navigates to the passage a thread annotates, whatever tab is open', async () => {
    // Scrolling to the anchor did nothing when its passage was on a tab that
    // was not showing: the panels are React state, and a hidden row cannot be
    // scrolled into view.
    mockGetPassageComments.mockResolvedValue([
      {
        passageUuid: 'p9',
        label: 's.1',
        type: 'summary',
        sort: 2,
        anchored: [
          {
            thread: thread('t1'),
            anchors: [{ uuid: 'a1', passageUuid: 'p9', start: 0, end: 4 }],
          },
        ],
        unanchored: [],
      },
    ]);

    render(<CommentsPanel workUuid="w1" />);
    await user.click(await screen.findByText('body of t1'));

    // A summary passage is read in the front matter, not the body.
    expect(mockUpdatePanel).toHaveBeenCalledWith({
      name: 'main',
      state: { open: true, tab: 'front', hash: 'p9' },
    });
    expect(mockSetFocusedComment).toHaveBeenCalledWith('t1');
  });

  it('does not navigate for an unanchored thread', async () => {
    // There is nowhere to go: no anchor places it.
    mockGetPassageComments.mockResolvedValue(
      page({ unanchored: [thread('gone')] }),
    );

    render(<CommentsPanel workUuid="w1" />);
    await user.click(await screen.findByText('body of gone'));

    expect(mockUpdatePanel).not.toHaveBeenCalled();
    expect(mockSetFocusedComment).toHaveBeenCalledWith('gone');
  });

  it('renders a comment body as markup, not as characters', async () => {
    mockGetPassageComments.mockResolvedValue(
      page({
        anchored: [
          {
            thread: thread('t1', {
              content: '<p>First</p><p>Second</p>',
            }),
            anchors: [{ uuid: 'a1', passageUuid: 'p1', start: 0, end: 4 }],
          },
        ],
      }),
    );

    render(<CommentsPanel workUuid="w1" />);

    // Two paragraphs, not one line reading "<p>First</p><p>Second</p>".
    expect(await screen.findByText('First')).toBeTruthy();
    expect(screen.getByText('Second')).toBeTruthy();
    expect(screen.queryByText(/<p>/)).toBeNull();
  });

  it('collapses a thread to the comment that opened it', async () => {
    mockGetPassageComments.mockResolvedValue(
      page({
        anchored: [
          {
            thread: thread('root', { replies: [thread('r1')], replyCount: 1 }),
            anchors: [{ uuid: 'a1', passageUuid: 'p1', start: 0, end: 4 }],
          },
        ],
      }),
    );

    render(<CommentsPanel workUuid="w1" />);
    await screen.findByText('body of r1');

    await user.click(screen.getByRole('button', { name: /Hide replies/ }));

    expect(screen.getByText('body of root')).toBeTruthy();
    expect(screen.queryByText('body of r1')).toBeNull();
    // The reply box goes with them: collapsed means the opening comment alone.
    expect(screen.queryByRole('button', { name: 'Reply' })).toBeNull();

    await user.click(screen.getByRole('button', { name: /1 reply/ }));

    expect(screen.getByText('body of r1')).toBeTruthy();
  });

  it('offers no collapse control on a thread with no replies', async () => {
    mockGetPassageComments.mockResolvedValue(
      page({
        anchored: [
          {
            thread: thread('alone'),
            anchors: [{ uuid: 'a1', passageUuid: 'p1', start: 0, end: 4 }],
          },
        ],
      }),
    );

    render(<CommentsPanel workUuid="w1" />);
    await screen.findByText('body of alone');

    expect(screen.queryByRole('button', { name: /replies/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Reply' })).toBeTruthy();
  });

  it('re-reads after a resolve so the change shows immediately', async () => {
    mockGetPassageComments.mockResolvedValue(
      page({
        anchored: [
          {
            thread: thread('t1'),
            anchors: [{ uuid: 'a1', passageUuid: 'p1', start: 0, end: 4 }],
          },
        ],
      }),
    );
    mockResolveComment.mockResolvedValue({ success: true });

    render(<CommentsPanel workUuid="w1" />);
    await screen.findByText('body of t1');
    mockGetPassageComments.mockClear();

    await user.click(screen.getByRole('button', { name: 'Resolve' }));

    expect(mockResolveComment).toHaveBeenCalledWith(
      expect.objectContaining({ uuid: 't1', resolved: true }),
    );
    await waitFor(() => expect(mockGetPassageComments).toHaveBeenCalled());
  });

  it('counts a thread the text still marks as anchored, though the server has none', async () => {
    // A thread created from the editor carries its mark at once and its anchor
    // only at the next passage save. Listing it as unanchored in between would
    // tell the author their new comment is attached to nothing, while the text
    // beside it shows the highlight.
    markInText('fresh');
    mockGetPassageComments.mockResolvedValue(
      page({ unanchored: [thread('fresh')] }),
    );

    render(<CommentsPanel workUuid="w1" />);

    expect(await screen.findByText('body of fresh')).toBeTruthy();
    expect(
      screen.queryByText(/Unanchored — no longer attached to any text/),
    ).toBeNull();
  });

  it('takes the anchors off the text before deleting a thread', async () => {
    // The other order leaves a mark naming a thread that no longer exists —
    // which the panel cannot render and nobody can remove.
    const order: string[] = [];
    const unsetComment = jest.fn(() => order.push('unset'));
    mockRequestEditorFor.mockResolvedValue({ commands: { unsetComment } });
    mockDeleteComment.mockImplementation(async () => {
      order.push('delete');
      return { success: true, deletedUuids: ['t1'] };
    });

    markInText('t1');
    mockGetPassageComments.mockResolvedValue(
      page({
        anchored: [
          {
            thread: thread('t1'),
            anchors: [{ uuid: 'a1', passageUuid: 'p1', start: 0, end: 4 }],
          },
        ],
      }),
    );

    render(<CommentsPanel workUuid="w1" />);
    await screen.findByText('body of t1');

    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Confirm' }));

    await waitFor(() => expect(mockDeleteComment).toHaveBeenCalled());
    expect(unsetComment).toHaveBeenCalledWith({ comment: 't1' });
    expect(order).toEqual(['unset', 'delete']);
  });

  describe('tags', () => {
    it('shows a tag on the comment carrying it, reply included', async () => {
      mockGetPassageComments.mockResolvedValue(
        page({
          anchored: [
            anchoredAt('t1', 'p1', {
              replies: [thread('r1', { tags: ['pending'] })],
              replyCount: 1,
            }),
          ],
        }),
      );

      render(<CommentsPanel workUuid="w1" />);

      const chip = await screen.findByText('pending');
      expect(chip.closest('[data-comment-tag]')).toBeTruthy();
    });

    it('tags a reply from the suggestions', async () => {
      mockGetPassageComments.mockResolvedValue(
        page({
          anchored: [
            anchoredAt('t1', 'p1', {
              replies: [thread('r1')],
              replyCount: 1,
            }),
          ],
        }),
      );

      render(<CommentsPanel workUuid="w1" />);
      await screen.findByText('body of r1');

      const [, onReply] = screen.getAllByRole('button', { name: '+ Tag' });
      await user.click(onReply);
      await user.click(screen.getByRole('button', { name: 'pending' }));

      expect(mockSetCommentTags).toHaveBeenCalledWith(
        expect.objectContaining({ uuid: 'r1', tags: ['pending'] }),
      );
    });

    it('tags with any value typed, normalized, alongside existing tags', async () => {
      mockGetPassageComments.mockResolvedValue(
        page({ anchored: [anchoredAt('t1', 'p1', { tags: ['pending'] })] }),
      );

      render(<CommentsPanel workUuid="w1" />);

      await user.click(await screen.findByRole('button', { name: '+ Tag' }));
      // Already carried, so not suggested again.
      expect(screen.queryByRole('button', { name: 'pending' })).toBeNull();
      await user.type(
        screen.getByRole('textbox', { name: 'New tag' }),
        '  Link Toh 123{Enter}',
      );

      expect(mockSetCommentTags).toHaveBeenCalledWith(
        expect.objectContaining({
          uuid: 't1',
          tags: ['pending', 'link toh 123'],
        }),
      );
      expect(mockSetFocusedComment).not.toHaveBeenCalled();
    });

    it('does not write when the input is dismissed', async () => {
      mockGetPassageComments.mockResolvedValue(
        page({ anchored: [anchoredAt('t1', 'p1')] }),
      );

      render(<CommentsPanel workUuid="w1" />);

      await user.click(await screen.findByRole('button', { name: '+ Tag' }));
      await user.type(
        screen.getByRole('textbox', { name: 'New tag' }),
        'draft{Escape}',
      );

      expect(mockSetCommentTags).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: '+ Tag' })).toBeTruthy();
    });

    it('untags from the chip', async () => {
      mockGetPassageComments.mockResolvedValue(
        page({ anchored: [anchoredAt('t1', 'p1', { tags: ['pending'] })] }),
      );

      render(<CommentsPanel workUuid="w1" />);

      await user.click(
        await screen.findByRole('button', { name: 'Remove pending' }),
      );

      expect(mockSetCommentTags).toHaveBeenCalledWith(
        expect.objectContaining({ uuid: 't1', tags: [] }),
      );
      expect(mockSetFocusedComment).not.toHaveBeenCalled();
    });

    it('lists every thread in the work carrying the filter tag', async () => {
      mockGetWorkCommentThreads.mockResolvedValue([
        place('t1'),
        place('t9', {
          entityUuid: 'p9',
          passageUuids: ['p9'],
          tags: ['pending'],
        }),
        place('t8', { entityUuid: 'p9', passageUuids: ['p9'] }),
      ]);
      mockGetPassageComments.mockResolvedValue([
        ...page({ anchored: [anchoredAt('t1', 'p1')] }),
        {
          passageUuid: 'p9',
          label: '9.1',
          type: 'translation',
          sort: 9,
          anchored: [anchoredAt('t9', 'p9'), anchoredAt('t8', 'p9')],
          unanchored: [],
        },
      ]);

      render(<CommentsPanel workUuid="w1" />);
      await screen.findByText('body of t1');

      await user.click(
        await screen.findByRole('button', { name: 'Filter by tag' }),
      );
      await user.click(screen.getByRole('button', { name: 'pending' }));

      expect(await screen.findByText('body of t9')).toBeTruthy();
      expect(screen.queryByText('body of t8')).toBeNull();
      expect(screen.queryByText('body of t1')).toBeNull();
    });

    it('reopens the filter showing only, after a hide filter is cleared', async () => {
      mockGetWorkCommentThreads.mockResolvedValue([
        place('t1', { tags: ['pending'] }),
        place('t2'),
      ]);
      mockGetPassageComments.mockResolvedValue(
        page({ anchored: [anchoredAt('t1', 'p1'), anchoredAt('t2', 'p1')] }),
      );

      render(<CommentsPanel workUuid="w1" />);
      await screen.findByText('body of t1');
      await hideTag(user, 'pending');
      await user.click(
        await screen.findByRole('button', { name: 'Clear pending filter' }),
      );
      await user.click(screen.getByRole('button', { name: 'Filter by tag' }));
      expect(
        screen.getByRole('combobox', { name: 'Filter mode' }).textContent,
      ).toBe('Only');
    });

    it('hides the threads carrying a tag, by any comment in them', async () => {
      mockGetWorkCommentThreads.mockResolvedValue([
        place('t1', { tags: ['pending'] }),
        place('t2'),
      ]);
      mockGetPassageComments.mockResolvedValue(
        page({ anchored: [anchoredAt('t1', 'p1'), anchoredAt('t2', 'p1')] }),
      );

      render(<CommentsPanel workUuid="w1" />);
      await screen.findByText('body of t1');

      await hideTag(user, 'pending');

      expect(await screen.findByText('Hidden: pending')).toBeTruthy();
      expect(screen.queryByText('body of t1')).toBeNull();
      expect(screen.getByText('body of t2')).toBeTruthy();

      await user.click(
        screen.getByRole('button', { name: 'Clear pending filter' }),
      );
      expect(await screen.findByText('body of t1')).toBeTruthy();
    });

    it('opens filtered when the URL names a tag', async () => {
      window.history.replaceState(null, '', '/?commentTag=Pending');

      render(<CommentsPanel workUuid="w1" />);

      expect(
        await screen.findByText('No comments tagged “pending” in this work.'),
      ).toBeTruthy();
    });

    it('filters by any tag typed, and suggests tags in the work', async () => {
      mockGetWorkCommentThreads.mockResolvedValue([
        place('t1', { tags: ['needs source'] }),
        place('t2', {
          entityUuid: 'p9',
          passageUuids: ['p9'],
          tags: ['query'],
        }),
      ]);
      mockGetPassageComments.mockResolvedValue(
        page({
          anchored: [anchoredAt('t1', 'p1', { tags: ['needs source'] })],
        }),
      );

      render(<CommentsPanel workUuid="w1" />);
      await screen.findByText('body of t1');

      await user.click(screen.getByRole('button', { name: 'Filter by tag' }));
      expect(screen.getByRole('button', { name: 'pending' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'needs source' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'query' })).toBeTruthy();

      await user.type(
        screen.getByRole('textbox', { name: 'Filter tag' }),
        'Link Toh 123{Enter}',
      );

      expect(
        await screen.findByText(
          'No comments tagged “link toh 123” in this work.',
        ),
      ).toBeTruthy();
      await user.click(
        await screen.findByRole('button', {
          name: 'Clear link toh 123 filter',
        }),
      );
      expect(await screen.findByText('body of t1')).toBeTruthy();
    });
  });

  describe('glossary definition threads', () => {
    /** A glossary entry holding `t1`, marked in its definition at `anchors`. */
    const entry = (anchors: { uuid: string; start: number; end: number }[]) => [
      {
        passageUuid: 'g9',
        label: 'Indra',
        type: 'glossary',
        sort: 0,
        anchored: [
          {
            thread: thread('t1', { tags: ['pending'] }),
            anchors: anchors.map((anchor) => ({
              ...anchor,
              passageUuid: 'g9',
            })),
          },
        ],
        unanchored: [],
      },
    ];
    /** `t1` as the work-wide read places a glossary thread: on no passage. */
    const onEntry = place('t1', {
      entityType: 'glossary',
      entityUuid: 'g9',
      passageUuids: [],
      tags: ['pending'],
    });

    beforeEach(() => {
      mockGetWorkCommentThreads.mockResolvedValue([onEntry, place('t0')]);
      mockGetPassageComments.mockResolvedValue(
        page({ anchored: [anchoredAt('t0', 'p1')] }),
      );
    });

    it('lists a thread marked in a definition and opens its entry', async () => {
      mockGetGlossaryComments.mockResolvedValue(
        entry([
          { uuid: 'a1', start: 2, end: 6 },
          { uuid: 'a2', start: 10, end: 14 },
        ]),
      );

      render(<CommentsPanel workUuid="w1" />);
      await user.click(await screen.findByText('body of t1'));

      expect(screen.getByText('Glossary Indra')).toBeTruthy();
      expect(screen.getByText('2 places')).toBeTruthy();
      expect(screen.queryByText(/Unanchored/)).toBeNull();
      expect(mockUpdatePanel).toHaveBeenCalledWith({
        name: 'right',
        state: { open: true, tab: 'glossary', hash: 'g9' },
      });
    });

    it('counts and filters a thread marked in a definition', async () => {
      mockGetGlossaryComments.mockResolvedValue(
        entry([{ uuid: 'a1', start: 2, end: 6 }]),
      );

      render(<CommentsPanel workUuid="w1" />);

      expect(await screen.findByText('body of t1')).toBeTruthy();
      expect(await screen.findByText('2 open')).toBeTruthy();

      await hideTag(user, 'pending');

      expect(await screen.findByText('1 open')).toBeTruthy();
      expect(screen.queryByText('body of t1')).toBeNull();
      expect(screen.getByText('body of t0')).toBeTruthy();
    });

    it('loads the entry holding its marks before taking them off', async () => {
      mockGetGlossaryComments.mockResolvedValue(
        entry([{ uuid: 'a1', start: 2, end: 6 }]),
      );

      render(<CommentsPanel workUuid="w1" />);
      await screen.findByText('body of t1');
      await user.click(screen.getAllByRole('button', { name: 'Delete' })[1]);
      await user.click(screen.getByRole('button', { name: 'Confirm' }));

      await waitFor(() =>
        expect(mockDeleteComment).toHaveBeenCalledWith(
          expect.objectContaining({ uuid: 't1' }),
        ),
      );
      expect(mockRemoveCommentAnchors).toHaveBeenCalledWith('t1', [], ['g9']);
    });

    it('loads no entry for a thread started on the entry as a whole', async () => {
      mockGetGlossaryComments.mockResolvedValue(entry([]));

      render(<CommentsPanel workUuid="w1" />);
      await screen.findByText('body of t1');
      await user.click(screen.getAllByRole('button', { name: 'Delete' })[1]);
      await user.click(screen.getByRole('button', { name: 'Confirm' }));

      await waitFor(() =>
        expect(mockRemoveCommentAnchors).toHaveBeenCalledWith('t1', [], []),
      );
    });

    it('keeps a thread whose entry it cannot reach, and opens the entry', async () => {
      mockRemoveCommentAnchors.mockResolvedValue(['g9']);
      mockGetGlossaryComments.mockResolvedValue(
        entry([{ uuid: 'a1', start: 2, end: 6 }]),
      );

      render(<CommentsPanel workUuid="w-glossary-blocked" />);
      await screen.findByText('body of t1');
      await user.click(screen.getAllByRole('button', { name: 'Delete' })[1]);
      await user.click(screen.getByRole('button', { name: 'Confirm' }));

      expect(await screen.findByText(/Delete it again to finish/)).toBeTruthy();
      expect(mockDeleteComment).not.toHaveBeenCalled();
      expect(mockUpdatePanel).toHaveBeenCalledWith({
        name: 'right',
        state: { open: true, tab: 'glossary', hash: 'g9' },
      });
    });
  });

  describe('whole work', () => {
    it('reads the comments of every passage holding a thread', async () => {
      mockGetWorkCommentThreads.mockResolvedValue([
        place('t1'),
        place('t9', { entityUuid: 'p9', passageUuids: ['p9'] }),
      ]);

      render(<CommentsPanel workUuid="w1" />);

      await waitFor(() =>
        expect(mockGetPassageComments).toHaveBeenCalledWith(
          expect.objectContaining({
            passageUuids: expect.arrayContaining(['p1', 'p9']),
          }),
        ),
      );
    });

    it('says when the work has no comments', async () => {
      mockGetWorkCommentThreads.mockResolvedValue([]);

      render(<CommentsPanel workUuid="w1" />);

      expect(await screen.findByText('No comments in this work.')).toBeTruthy();
      expect(mockGetPassageComments).not.toHaveBeenCalled();
    });

    it('says so when the work cannot be read, rather than claiming none', async () => {
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
      mockGetWorkCommentThreads.mockResolvedValue(null);

      render(<CommentsPanel workUuid="w1" />);

      expect(
        await screen.findByText(
          'Could not load this work’s comments. Reload to try again.',
        ),
      ).toBeTruthy();
      expect(screen.queryByText('No comments in this work.')).toBeNull();
    });

    it('takes the mark off a resolved thread the filter hides, even with resolved shown', async () => {
      mockGetWorkCommentThreads.mockResolvedValue([
        place('done', {
          tags: ['pending'],
          resolvedAt: '2026-09-02T00:00:00Z',
        }),
        place('live'),
      ]);
      mockGetPassageComments.mockResolvedValue(
        page({
          anchored: [
            {
              thread: thread('done', { resolvedAt: '2026-09-02T00:00:00Z' }),
              anchors: [{ uuid: 'a1', passageUuid: 'p1', start: 0, end: 4 }],
            },
            {
              thread: thread('live'),
              anchors: [{ uuid: 'a2', passageUuid: 'p1', start: 8, end: 12 }],
            },
          ],
        }),
      );

      render(<CommentsPanel workUuid="w1" />);
      await screen.findByText('body of live');
      await hideTag(user, 'pending');
      await screen.findByText('Hidden: pending');

      expect(anchorRules()).toContain('[comment="done"]');
      expect(
        screen.queryByRole('button', { name: /Show \d+ resolved/ }),
      ).toBeNull();
    });

    it('lists a thread the text pointed at, though the filter hides it', async () => {
      mockNavigation.focusedComment = 'hidden';
      window.history.replaceState(null, '', '/?commentTag=other');
      mockGetWorkCommentThreads.mockResolvedValue([place('hidden')]);
      mockGetPassageComments.mockResolvedValue(
        page({ anchored: [anchoredAt('hidden', 'p1')] }),
      );

      render(<CommentsPanel workUuid="w1" />);

      expect(await screen.findByText('body of hidden')).toBeTruthy();
    });

    it('loads the passages anchoring a thread before taking its marks off', async () => {
      mockGetWorkCommentThreads.mockResolvedValue([
        place('far', {
          entityUuid: 'p1',
          passageUuids: ['p9'],
          anchored: true,
        }),
      ]);
      mockGetPassageComments.mockResolvedValue([
        {
          passageUuid: 'p9',
          label: '9.1',
          type: 'translation',
          sort: 9,
          anchored: [anchoredAt('far', 'p9')],
          unanchored: [],
        },
      ]);

      render(<CommentsPanel workUuid="w1" />);
      await screen.findByText('body of far');
      await user.click(screen.getByRole('button', { name: 'Delete' }));
      await user.click(screen.getByRole('button', { name: 'Confirm' }));

      await waitFor(() =>
        expect(mockRemoveCommentAnchors).toHaveBeenCalledWith(
          'far',
          ['p9'],
          [],
        ),
      );
    });

    it('keeps a thread whose mark it cannot reach, and opens its passage instead', async () => {
      mockRemoveCommentAnchors.mockResolvedValue(['p9']);
      mockGetWorkCommentThreads.mockResolvedValue([
        place('far', {
          entityUuid: 'p1',
          passageUuids: ['p9'],
          anchored: true,
        }),
      ]);
      mockGetPassageComments.mockResolvedValue([
        {
          passageUuid: 'p9',
          label: '9.1',
          type: 'translation',
          sort: 9,
          anchored: [anchoredAt('far', 'p9')],
          unanchored: [],
        },
      ]);

      // Its own work: a blocked delete outlives the panel.
      const { unmount } = render(<CommentsPanel workUuid="w-blocked" />);
      await screen.findByText('body of far');
      await user.click(screen.getByRole('button', { name: 'Delete' }));
      await user.click(screen.getByRole('button', { name: 'Confirm' }));

      expect(await screen.findByText(/Delete it again to finish/)).toBeTruthy();
      expect(mockDeleteComment).not.toHaveBeenCalled();
      expect(mockUpdatePanel).toHaveBeenCalledWith(
        expect.objectContaining({
          state: expect.objectContaining({ hash: 'p9' }),
        }),
      );

      // On a phone, opening the passage closes the panel.
      unmount();
      mockSetFocusedComment.mockClear();
      render(<CommentsPanel workUuid="w-blocked" />);

      expect(await screen.findByText(/Delete it again to finish/)).toBeTruthy();
      expect(mockSetFocusedComment).toHaveBeenCalledWith('far');
    });

    it('leaves the thread the reader reopened the panel on focused', async () => {
      mockRemoveCommentAnchors.mockResolvedValue(['p9']);
      mockGetWorkCommentThreads.mockResolvedValue([
        place('far', {
          entityUuid: 'p1',
          passageUuids: ['p9'],
          anchored: true,
        }),
      ]);
      mockGetPassageComments.mockResolvedValue([
        {
          passageUuid: 'p9',
          label: '9.1',
          type: 'translation',
          sort: 9,
          anchored: [anchoredAt('far', 'p9')],
          unanchored: [],
        },
      ]);
      const { unmount } = render(<CommentsPanel workUuid="w-reopened" />);
      await screen.findByText('body of far');
      await user.click(screen.getByRole('button', { name: 'Delete' }));
      await user.click(screen.getByRole('button', { name: 'Confirm' }));
      await screen.findByText(/Delete it again to finish/);

      unmount();
      mockSetFocusedComment.mockClear();
      mockNavigation.focusedComment = 'other';
      render(<CommentsPanel workUuid="w-reopened" />);
      await screen.findByText(/Delete it again to finish/);

      expect(mockSetFocusedComment).not.toHaveBeenCalledWith('far');
    });

    it('keeps the notice when a different comment is deleted', async () => {
      mockRemoveCommentAnchors.mockImplementation(async (uuid: string) =>
        uuid === 'far' ? ['p9'] : [],
      );
      mockGetWorkCommentThreads.mockResolvedValue([
        place('far', {
          entityUuid: 'p1',
          passageUuids: ['p9'],
          anchored: true,
        }),
        place('near', {
          entityUuid: 'p9',
          passageUuids: ['p9'],
          anchored: true,
        }),
      ]);
      mockGetPassageComments.mockResolvedValue([
        {
          passageUuid: 'p9',
          label: '9.1',
          type: 'translation',
          sort: 9,
          anchored: [anchoredAt('far', 'p9'), anchoredAt('near', 'p9')],
          unanchored: [],
        },
      ]);
      render(<CommentsPanel workUuid="w-other-delete" />);
      await screen.findByText('body of near');
      const [farDelete, nearDelete] = screen.getAllByRole('button', {
        name: 'Delete',
      });
      await user.click(farDelete);
      await user.click(screen.getByRole('button', { name: 'Confirm' }));
      await screen.findByText(/Delete it again to finish/);

      await user.click(nearDelete);
      await user.click(screen.getByRole('button', { name: 'Confirm' }));
      await waitFor(() =>
        expect(mockDeleteComment).toHaveBeenCalledWith(
          expect.objectContaining({ uuid: 'near' }),
        ),
      );

      expect(screen.getByText(/Delete it again to finish/)).toBeTruthy();
    });

    it('says there are no open comments when only resolved ones exist', async () => {
      mockGetWorkCommentThreads.mockResolvedValue([
        place('done', { resolvedAt: '2026-09-02T00:00:00Z' }),
      ]);
      mockGetPassageComments.mockResolvedValue(
        page({
          anchored: [
            anchoredAt('done', 'p1', { resolvedAt: '2026-09-02T00:00:00Z' }),
          ],
        }),
      );

      render(<CommentsPanel workUuid="w1" />);

      expect(
        await screen.findByText('No open comments in this work.'),
      ).toBeTruthy();
      expect(screen.queryByText('No comments in this work.')).toBeNull();
    });

    it('says so when the threads it counts do not load', async () => {
      mockGetPassageComments.mockResolvedValue([]);

      render(<CommentsPanel workUuid="w1" />);

      expect(
        await screen.findByText(
          'Could not load some of these comments. Reload to try again.',
        ),
      ).toBeTruthy();
    });

    it('says so when some of the threads it counts do not load', async () => {
      mockGetWorkCommentThreads.mockResolvedValue([
        place('t1'),
        place('t2', { entityUuid: 'p2', passageUuids: ['p2'] }),
      ]);
      // The read holding t2's passage failed; t1's came back.
      mockGetPassageComments.mockResolvedValue(
        page({ anchored: [anchoredAt('t1', 'p1')] }),
      );

      render(<CommentsPanel workUuid="w1" />);

      expect(await screen.findByText('body of t1')).toBeTruthy();
      expect(
        await screen.findByText(
          'Could not load some of these comments. Reload to try again.',
        ),
      ).toBeTruthy();
    });

    it('reports a focused thread that does not load, though the filters would hide it', async () => {
      mockNavigation.focusedComment = 'done';
      mockGetWorkCommentThreads.mockResolvedValue([
        place('done', { resolvedAt: '2026-09-02T00:00:00Z' }),
      ]);
      mockGetPassageComments.mockResolvedValue([]);

      render(<CommentsPanel workUuid="w1" />);

      expect(
        await screen.findByText(
          'Could not load some of these comments. Reload to try again.',
        ),
      ).toBeTruthy();
    });

    it('does not open the passage when a comment action is clicked', async () => {
      mockGetWorkCommentThreads.mockResolvedValue([place('t1')]);
      mockGetPassageComments.mockResolvedValue(
        page({ anchored: [anchoredAt('t1', 'p1')] }),
      );

      render(<CommentsPanel workUuid="w1" />);
      await screen.findByText('body of t1');
      await user.click(screen.getByRole('button', { name: 'Delete' }));

      expect(screen.getByRole('button', { name: 'Confirm' })).toBeTruthy();
      expect(mockUpdatePanel).not.toHaveBeenCalled();
      expect(mockSetFocusedComment).not.toHaveBeenCalled();
    });

    it('opens the passage when the card is clicked beside its actions', async () => {
      mockGetWorkCommentThreads.mockResolvedValue([place('t1')]);
      mockGetPassageComments.mockResolvedValue(
        page({ anchored: [anchoredAt('t1', 'p1')] }),
      );

      render(<CommentsPanel workUuid="w1" />);
      await screen.findByText('body of t1');
      const actions = screen.getByRole('button', { name: 'Delete' })
        .parentElement as HTMLElement;
      await user.click(actions);

      expect(mockSetFocusedComment).toHaveBeenCalledWith('t1');
    });

    it('does not report missing comments while a read is outstanding', async () => {
      mockGetWorkCommentThreads.mockResolvedValue([place('t1')]);
      mockGetPassageComments.mockReturnValue(new Promise(() => undefined));

      render(<CommentsPanel workUuid="w1" />);
      await act(async () => {
        await Promise.resolve();
      });

      expect(screen.queryByText(/Could not load/)).toBeNull();
    });

    it('does not call a work empty while its threads are still being read', async () => {
      mockGetPassageComments.mockReturnValue(new Promise(() => undefined));

      render(<CommentsPanel workUuid="w1" />);

      expect(await screen.findByText('1 open')).toBeTruthy();
      expect(screen.queryByText('No comments in this work.')).toBeNull();
    });

    it('summarizes the open and resolved threads the filter lists', async () => {
      mockGetWorkCommentThreads.mockResolvedValue([
        place('t1', { tags: ['pending'] }),
        place('t2', { resolvedAt: '2026-12-01T00:00:00Z' }),
        place('t3'),
      ]);

      render(<CommentsPanel workUuid="w1" />);

      expect(await screen.findByText('2 open · 1 resolved')).toBeTruthy();

      await hideTag(user, 'pending');

      expect(await screen.findByText('1 open · 1 resolved')).toBeTruthy();
    });
  });

  describe('unanchored work comments and read-only deletion', () => {
    it('lists work-level unanchored threads from getWorkComments', async () => {
      mockGetWorkCommentThreads.mockResolvedValue([
        place('w-thread', {
          entityType: 'work',
          entityUuid: 'w1',
          passageUuids: [],
        }),
      ]);
      mockGetWorkComments.mockResolvedValue([
        {
          passageUuid: 'w1',
          label: '',
          type: 'work',
          sort: Number.MAX_SAFE_INTEGER,
          anchored: [],
          unanchored: [thread('w-thread')],
        },
      ]);

      render(<CommentsPanel workUuid="w1" />);

      expect(await screen.findByText('body of w-thread')).toBeTruthy();
      expect(screen.getByText('Unanchored')).toBeTruthy();
    });

    it('starts a new unanchored work-level thread from the panel header', async () => {
      mockGetWorkCommentThreads.mockResolvedValue([]);
      mockCreateComment.mockResolvedValue({
        success: true,
        comment: { uuid: 'new-unanchored' },
      });

      render(<CommentsPanel workUuid="w1" />);
      await screen.findByText('No comments in this work.');

      await user.click(screen.getByRole('button', { name: 'New comment' }));
      await writeInComposer('General editorial note.', 'Add a comment…');
      await user.click(screen.getByRole('button', { name: 'Comment' }));

      await waitFor(() =>
        expect(mockCreateComment).toHaveBeenCalledWith(
          expect.objectContaining({
            entityUuid: 'w1',
            entityType: 'work',
            content: '<p>General editorial note.</p>',
          }),
        ),
      );
      expect(mockSetFocusedComment).toHaveBeenCalledWith('new-unanchored');
    });

    it('deletes every raw passage anchor via deleteCommentAnchor in read-only mode before deleting the thread', async () => {
      mockEditorState.readOnly = true;
      const order: string[] = [];
      mockDeleteCommentAnchor.mockImplementation(
        async ({ uuid }: { uuid: string }) => {
          order.push(`anchor:${uuid}`);
          return { success: true, uuid };
        },
      );
      mockRemoveCommentAnchors.mockImplementation(async () => {
        order.push('adjust');
        return [];
      });
      mockDeleteComment.mockImplementation(async () => {
        order.push('delete');
        return { success: true, deletedUuids: ['t1'] };
      });
      mockGetWorkCommentThreads.mockResolvedValue([
        place('t1', { passageUuids: ['p1'], anchored: true }),
      ]);
      mockGetPassageComments.mockResolvedValue(
        page({
          anchored: [
            {
              thread: thread('t1'),
              anchors: [
                { uuid: 'a1', passageUuid: 'p1', start: 0, end: 4 },
                { uuid: 'a2', passageUuid: 'p1', start: 4, end: 8 },
              ],
            },
          ],
        }),
      );

      render(<CommentsPanel workUuid="w1" />);
      await screen.findByText('body of t1');

      await user.click(screen.getByRole('button', { name: 'Delete' }));
      await user.click(screen.getByRole('button', { name: 'Confirm' }));

      await waitFor(() => expect(mockDeleteComment).toHaveBeenCalled());
      expect(mockRemoveCommentAnchors).toHaveBeenCalledWith(
        't1',
        [],
        [],
        'adjustment',
      );
      expect(order).toEqual(['anchor:a1', 'anchor:a2', 'adjust', 'delete']);
    });

    it('aborts thread deletion in read-only mode when deleting an anchor fails', async () => {
      mockEditorState.readOnly = true;
      mockDeleteCommentAnchor.mockResolvedValue({
        success: false,
        error: 'denied',
      });
      mockGetWorkCommentThreads.mockResolvedValue([
        place('t1', { passageUuids: ['p1'], anchored: true }),
      ]);
      mockGetPassageComments.mockResolvedValue(
        page({ anchored: [anchoredAt('t1', 'p1')] }),
      );

      render(<CommentsPanel workUuid="w1" />);
      await screen.findByText('body of t1');

      await user.click(screen.getByRole('button', { name: 'Delete' }));
      await user.click(screen.getByRole('button', { name: 'Confirm' }));

      await waitFor(() => expect(mockDeleteCommentAnchor).toHaveBeenCalled());
      expect(mockDeleteComment).not.toHaveBeenCalled();
      expect(mockRemoveCommentAnchors).not.toHaveBeenCalled();
    });

    it('reloads panel state if a multi-anchor read-only delete fails partway', async () => {
      mockEditorState.readOnly = true;
      mockDeleteCommentAnchor
        .mockResolvedValueOnce({ success: true, uuid: 'a1' })
        .mockResolvedValueOnce({ success: false, error: 'boom' });
      mockGetWorkCommentThreads.mockResolvedValue([
        place('t1', { passageUuids: ['p1'], anchored: true }),
      ]);
      mockGetPassageComments.mockResolvedValue(
        page({
          anchored: [
            {
              thread: thread('t1'),
              anchors: [
                { uuid: 'a1', passageUuid: 'p1', start: 0, end: 4 },
                { uuid: 'a2', passageUuid: 'p1', start: 4, end: 8 },
              ],
            },
          ],
        }),
      );

      render(<CommentsPanel workUuid="w1" />);
      await screen.findByText('body of t1');
      mockGetWorkCommentThreads.mockClear();

      await user.click(screen.getByRole('button', { name: 'Delete' }));
      await user.click(screen.getByRole('button', { name: 'Confirm' }));

      await waitFor(() =>
        expect(mockDeleteCommentAnchor).toHaveBeenCalledTimes(2),
      );
      expect(mockDeleteComment).not.toHaveBeenCalled();
      await waitFor(() => expect(mockGetWorkCommentThreads).toHaveBeenCalled());
    });

    it('refuses read-only deletion of a bibliography-anchored thread', async () => {
      mockEditorState.readOnly = true;
      mockGetWorkCommentThreads.mockResolvedValue([
        place('b-thread', {
          entityType: 'bibliography',
          entityUuid: 'b1',
          passageUuids: [],
        }),
      ]);
      mockGetBibliographyComments.mockResolvedValue([
        {
          passageUuid: 'b1',
          label: '1.2',
          type: 'bibliography',
          sort: 0,
          anchored: [
            {
              thread: thread('b-thread'),
              anchors: [{ uuid: 'ba1', passageUuid: 'b1', start: 0, end: 4 }],
            },
          ],
          unanchored: [],
        },
      ]);

      render(<CommentsPanel workUuid="w1" />);
      await screen.findByText('body of b-thread');

      await user.click(screen.getByRole('button', { name: 'Delete' }));
      await user.click(screen.getByRole('button', { name: 'Confirm' }));

      expect(mockDeleteCommentAnchor).not.toHaveBeenCalled();
      expect(mockDeleteComment).not.toHaveBeenCalled();
    });
  });
});
