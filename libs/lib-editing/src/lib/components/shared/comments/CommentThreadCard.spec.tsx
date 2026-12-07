import type { CommentThread } from '@eightyfourthousand/data-access';
import { fireEvent, render, screen } from '@testing-library/react';
import { type CommentActions, CommentThreadCard } from './CommentThreadCard';

const URL = 'https://studio.test/e/1?toh=toh60&left=open%3Atoc';

const thread: CommentThread = {
  uuid: 't1',
  content: `<p>See ${URL.replace('&', '&amp;')} for the source.</p>`,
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
    const link = screen.getByRole('link', { name: URL });
    expect(link.getAttribute('href')).toBe(URL);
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

  it('does not select the thread when a link is clicked', () => {
    const onSelect = renderCard();
    fireEvent.click(screen.getByRole('link', { name: URL }));
    expect(onSelect).not.toHaveBeenCalled();
  });
});
