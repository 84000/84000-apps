import type { CommentThread } from '@eightyfourthousand/data-access';
import { fireEvent, render, screen } from '@testing-library/react';
import { type CommentActions, CommentThreadCard } from './CommentThreadCard';

// See PassageStackController.spec.ts — the composer's mention list reaches
// `data-access/ssr` through the shared barrel, which leaks these.
jest.mock('next/server', () => ({
  NextRequest: class {},
  NextResponse: class {},
}));
jest.mock('resend', () => ({ Resend: class {} }));

const LINK = 'https://studio.test/e/1?toh=toh60&left=open%3Atoc';

const thread: CommentThread = {
  uuid: 't1',
  content: `<p>See ${LINK.replace('&', '&amp;')} for the source.</p>`,
  author: { id: 'u1', displayName: 'Editor' },
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
  tags: [],
  replies: [],
  replyCount: 0,
};

const actions = {} as CommentActions;

const renderCard = () => {
  const onSelect = jest.fn();
  render(
    <CommentThreadCard
      thread={thread}
      actions={actions}
      onHover={jest.fn()}
      onSelect={onSelect}
    />,
  );
  return onSelect;
};

describe('CommentThreadCard', () => {
  afterEach(() => window.getSelection()?.removeAllRanges());

  it('renders a URL in the body as a link that opens in a new tab', () => {
    renderCard();
    const link = screen.getByRole('link', { name: LINK });
    expect(link.getAttribute('href')).toBe(LINK);
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('selects the thread on a plain click', () => {
    const onSelect = renderCard();
    fireEvent.click(screen.getByText(/for the source/));
    expect(onSelect).toHaveBeenCalledWith('t1');
  });

  it('does not select the thread when the click ends a text selection', () => {
    const onSelect = renderCard();
    const body = screen.getByText(/for the source/);
    const range = document.createRange();
    range.selectNodeContents(body);
    window.getSelection()?.addRange(range);

    fireEvent.click(body);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('does not select the thread on a double or triple click', () => {
    const onSelect = renderCard();
    fireEvent.click(screen.getByText(/for the source/), { detail: 2 });
    fireEvent.click(screen.getByText(/for the source/), { detail: 3 });
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('selects the thread when the selection is elsewhere on the page', () => {
    const outside = document.body.appendChild(document.createElement('p'));
    outside.textContent = 'Elsewhere';
    const onSelect = renderCard();
    const range = document.createRange();
    range.selectNodeContents(outside);
    window.getSelection()?.addRange(range);

    fireEvent.click(screen.getByText(/for the source/));
    expect(onSelect).toHaveBeenCalledWith('t1');
    outside.remove();
  });

  it('does not select the thread when a link is clicked', () => {
    const onSelect = renderCard();
    fireEvent.click(screen.getByRole('link', { name: LINK }));
    expect(onSelect).not.toHaveBeenCalled();
  });
});
