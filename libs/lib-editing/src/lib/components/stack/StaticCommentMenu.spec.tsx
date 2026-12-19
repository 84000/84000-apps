import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef } from 'react';
import { PassageStackController } from './PassageStackController';
import { StaticCommentMenu } from './StaticCommentMenu';
import { createStackWorkDocument } from './stack-work';
import {
  stubComposerLayout,
  writeInComposer,
} from '../shared/comments/comment-composer.fixture';

jest.mock('next/server', () => ({
  NextRequest: class {},
  NextResponse: class {},
}));
jest.mock('resend', () => ({ Resend: class {} }));

const mockCreateComment = jest.fn();
const mockCreateCommentAnchor = jest.fn();
jest.mock('@eightyfourthousand/client-graphql', () => ({
  createGraphQLClient: () => ({}),
  createComment: (...args: unknown[]) => mockCreateComment(...args),
  createCommentAnchor: (...args: unknown[]) => mockCreateCommentAnchor(...args),
}));

const mockSetFocusedComment = jest.fn();
const mockUpdatePanel = jest.fn();
const mockRefreshComments = jest.fn();
jest.mock('../shared/NavigationContext', () => ({
  useNavigation: () => ({
    commentsPanel: true,
    setFocusedComment: mockSetFocusedComment,
    updatePanel: mockUpdatePanel,
    refreshComments: mockRefreshComments,
  }),
}));

beforeAll(() => {
  stubComposerLayout();
  Range.prototype.getBoundingClientRect = () => new DOMRect(100, 120, 80, 20);
});

afterEach(() => {
  window.getSelection()?.removeAllRanges();
  jest.clearAllMocks();
});

const Harness = ({ controller }: { controller: PassageStackController }) => {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div ref={ref}>
      <div data-stack-passage="p1">
        <div className="tiptap pm-text-metrics">
          <p>Homage to the Buddha.</p>
        </div>
      </div>
      <StaticCommentMenu controller={controller} containerRef={ref} />
    </div>
  );
};

const buildController = () => {
  const work = createStackWorkDocument({ workUuid: 'w1' });
  work.seedSpine([{ uuid: 'p1', label: '1.1', type: 'translation' }]);
  work.store.create('p1', [
    {
      type: 'paragraph',
      attrs: { uuid: 'para-1' },
      content: [{ type: 'text', text: 'Homage to the Buddha.' }],
    },
  ]);
  work.store.peek('p1')?.markSynced();
  return new PassageStackController({ work, readOnly: true });
};

const selectWord = (word: string) => {
  const textNode = document.querySelector('[data-stack-passage="p1"] p')!
    .firstChild!;
  const content = textNode.textContent ?? '';
  const start = content.indexOf(word);
  const range = document.createRange();
  range.setStart(textNode, start);
  range.setEnd(textNode, start + word.length);
  const sel = window.getSelection()!;
  sel.removeAllRanges();
  sel.addRange(range);
  document.dispatchEvent(new Event('selectionchange'));
};

describe('StaticCommentMenu', () => {
  it('anchors a new comment on a static text selection without dirtying the passage', async () => {
    const user = userEvent.setup();
    const controller = buildController();
    mockCreateComment.mockResolvedValue({
      success: true,
      comment: { uuid: 'thread-1' },
    });
    mockCreateCommentAnchor.mockResolvedValue({
      success: true,
      anchor: {
        annotationUuid: 'ann-1',
        passageUuid: 'p1',
        passageLabel: '1.1',
        start: 14,
        end: 20,
        text: 'Buddha',
      },
    });

    render(<Harness controller={controller} />);

    act(() => selectWord('Buddha'));

    const trigger = await screen.findByRole('button', {
      name: 'Comment on selection',
    });
    await user.click(trigger);

    await writeInComposer('Check translation of Buddha.', 'Add a comment…');
    await user.click(screen.getByRole('button', { name: 'Comment' }));

    await waitFor(() => expect(mockCreateCommentAnchor).toHaveBeenCalled());

    expect(mockCreateComment).toHaveBeenCalledWith(
      expect.objectContaining({
        entityUuid: 'p1',
        entityType: 'passage',
        content: '<p>Check translation of Buddha.</p>',
      }),
    );
    expect(mockCreateCommentAnchor).toHaveBeenCalledWith(
      expect.objectContaining({
        commentUuid: 'thread-1',
        passageUuid: 'p1',
        start: 14,
        end: 20,
      }),
    );
    expect(mockRefreshComments).toHaveBeenCalled();
    expect(mockSetFocusedComment).toHaveBeenCalledWith('thread-1');
    expect(mockUpdatePanel).toHaveBeenCalledWith({
      name: 'left',
      state: { open: true, tab: 'comments', hash: 'thread-1' },
    });

    const doc = controller.work.store.peek('p1')!;
    expect(doc.isDirty).toBe(false);
    expect(doc.loadedCommentAnnotations()).toEqual(['ann-1']);
    expect(controller.getStaticHTML('p1')).toContain('comment="thread-1"');
  });

  it('refuses to comment on a dirty in-memory passage in read-only mode', async () => {
    const user = userEvent.setup();
    const controller = buildController();
    controller.work.store.peek('p1')?.markDirty();

    render(<Harness controller={controller} />);
    act(() => selectWord('Buddha'));

    await user.click(
      await screen.findByRole('button', { name: 'Comment on selection' }),
    );
    await writeInComposer('On unsaved text.', 'Add a comment…');
    await user.click(screen.getByRole('button', { name: 'Comment' }));

    expect(mockCreateComment).not.toHaveBeenCalled();
    expect(mockCreateCommentAnchor).not.toHaveBeenCalled();
  });

  it('keeps the comment and opens the panel if createCommentAnchor fails', async () => {
    const user = userEvent.setup();
    const controller = buildController();
    mockCreateComment.mockResolvedValue({
      success: true,
      comment: { uuid: 'thread-unanchored' },
    });
    mockCreateCommentAnchor.mockResolvedValue({
      success: false,
      error: 'range error',
    });

    render(<Harness controller={controller} />);
    act(() => selectWord('Buddha'));

    await user.click(
      await screen.findByRole('button', { name: 'Comment on selection' }),
    );
    await writeInComposer('Fallback note.', 'Add a comment…');
    await user.click(screen.getByRole('button', { name: 'Comment' }));

    await waitFor(() => expect(mockCreateCommentAnchor).toHaveBeenCalled());
    expect(mockRefreshComments).toHaveBeenCalled();
    expect(mockSetFocusedComment).toHaveBeenCalledWith('thread-unanchored');
    expect(controller.work.store.peek('p1')!.isDirty).toBe(false);
    expect(controller.getStaticHTML('p1')).not.toContain('thread-unanchored');
  });

  it('aborts without creating an anchor when createComment fails', async () => {
    const user = userEvent.setup();
    const controller = buildController();
    mockCreateComment.mockResolvedValue({
      success: false,
      error: 'denied',
    });

    render(<Harness controller={controller} />);
    act(() => selectWord('Buddha'));

    await user.click(
      await screen.findByRole('button', { name: 'Comment on selection' }),
    );
    await writeInComposer('Will fail.', 'Add a comment…');
    await user.click(screen.getByRole('button', { name: 'Comment' }));

    await waitFor(() => expect(mockCreateComment).toHaveBeenCalled());
    expect(mockCreateCommentAnchor).not.toHaveBeenCalled();
    expect(mockRefreshComments).not.toHaveBeenCalled();
  });
});
