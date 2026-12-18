import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { item, noFolios, set } from './comparison-set.fixture';
import type { ComparisonSet } from './comparison-set';
import { COMPARISON_SEND_TIMEOUT_MS, ComparisonView } from './ComparisonView';

const onSend = jest.fn<Promise<boolean>, [string]>();
const FAILED = 'Could not send to Claude. Your decisions are kept.';

const inItem = (n: number) =>
  within(screen.getByRole('article', { name: `Item ${n}` }));
const radio = (n: number, name: string) =>
  inItem(n).getByRole('radio', { name }) as HTMLInputElement;
const sendButton = () =>
  screen.getByRole('button', { name: 'Send to Claude' }) as HTMLButtonElement;
const lastMessage = () => {
  const text = onSend.mock.calls.at(-1)?.[0] ?? '';
  return JSON.parse(text.split('```json\n')[1].split('\n```')[0]);
};
const open = (comparison: ComparisonSet) =>
  render(
    <ComparisonView set={comparison} folioSource={noFolios} onSend={onSend} />,
  );

beforeAll(() => {
  Element.prototype.scrollIntoView = jest.fn();
});
beforeEach(() => onSend.mockReset().mockResolvedValue(true));

describe('ComparisonView: suggestions', () => {
  const suggested = set(2, {
    actions: [
      { id: 'approve', label: 'Approve' },
      { id: 'drop', label: 'Drop' },
    ],
    items: [
      item(1, {
        suggestion: { action: 'approve', option: 'b', reason: 'Closer' },
      }),
      item(2, { suggestion: { action: 'drop' } }),
    ],
  });

  it('offers Accept on a suggestion with only a reason, disabled', () => {
    open(set(1, { items: [item(1, { suggestion: { reason: 'Unsure' } })] }));

    const note = within(
      inItem(1).getByRole('complementary', { name: 'Suggestion' }),
    );
    expect(note.getByText('Unsure')).toBeTruthy();
    expect(
      (
        note.getByRole('button', {
          name: 'Accept suggestion',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });

  it("shows the agent's suggestion, and leaves the item undecided", async () => {
    open(suggested);

    const note = within(
      inItem(1).getByRole('complementary', { name: 'Suggestion' }),
    );
    expect(note.getByText('Approve · Free')).toBeTruthy();
    expect(note.getByText('Closer')).toBeTruthy();
    expect(radio(1, 'Free').checked).toBe(false);

    fireEvent.click(sendButton());
    await screen.findByText('Sent to Claude.');
    expect(onSend.mock.calls[0][0]).toMatch(
      /^Comparison decisions: 0 of 2 items decided, 2 undecided\./,
    );
    expect(lastMessage()).toEqual({ decisions: [], undecided: 2 });
  });

  it('accepts a suggestion as the user own choice, which they can still change', async () => {
    open(suggested);

    fireEvent.click(
      inItem(1).getByRole('button', { name: 'Accept suggestion' }),
    );
    expect(radio(1, 'Free').checked).toBe(true);
    expect(
      inItem(1)
        .getByRole('button', { name: 'Approve' })
        .getAttribute('aria-pressed'),
    ).toBe('true');
    fireEvent.click(
      inItem(2).getByRole('button', { name: 'Accept suggestion' }),
    );
    fireEvent.click(inItem(2).getByRole('button', { name: 'Drop' }));

    fireEvent.click(sendButton());
    await screen.findByText('Sent to Claude.');
    expect(lastMessage().decisions).toEqual([
      { id: 'i1', action: 'approve', option: 'b' },
    ]);
  });
});

describe('ComparisonView: sending', () => {
  it('heads the message, holds no cell text, and sends the new state after a change', async () => {
    open(set(2, { title: 'Ch. 2' }));

    fireEvent.click(radio(1, 'Literal'));
    fireEvent.click(sendButton());
    await screen.findByText('Sent to Claude.');
    const first = onSend.mock.calls[0][0];
    expect(first).toMatch(
      /^Comparison decisions for "Ch\. 2": 1 of 2 items decided, 1 undecided\./,
    );
    expect(first).not.toMatch(/བོད|English 1|Other 1|looser/);

    fireEvent.click(radio(1, 'Free'));
    expect(screen.queryByText('Sent to Claude.')).toBeNull();
    fireEvent.click(sendButton());
    await screen.findByText('Sent to Claude.');
    expect(onSend).toHaveBeenCalledTimes(2);
    expect(lastMessage().decisions).toEqual([{ id: 'i1', option: 'b' }]);
  });

  it('keeps every decision when the host refuses the message', async () => {
    onSend.mockResolvedValue(false);
    open(set(1));
    fireEvent.click(radio(1, 'Free'));
    fireEvent.click(sendButton());

    expect(await screen.findByText(FAILED)).toBeTruthy();
    expect(radio(1, 'Free').checked).toBe(true);
  });

  it('gives up on a send the host never answers, keeping the decisions', async () => {
    jest.useFakeTimers();
    try {
      onSend.mockImplementation(() => new Promise<boolean>(() => undefined));
      open(set(1));
      fireEvent.click(radio(1, 'Free'));
      fireEvent.click(sendButton());
      expect(sendButton().disabled).toBe(true);

      await act(async () => {
        await jest.advanceTimersByTimeAsync(COMPARISON_SEND_TIMEOUT_MS - 1);
      });
      expect(screen.queryByText(FAILED)).toBeNull();
      await act(async () => {
        await jest.advanceTimersByTimeAsync(1);
      });

      expect(screen.getByText(FAILED)).toBeTruthy();
      expect(sendButton().disabled).toBe(false);
      expect(radio(1, 'Free').checked).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });

  it('keeps the failure when the host answers after the timeout', async () => {
    jest.useFakeTimers();
    try {
      let finish: (sent: boolean) => void = () => undefined;
      onSend.mockImplementation(
        () => new Promise<boolean>((resolve) => (finish = resolve)),
      );
      open(set(1));
      fireEvent.click(radio(1, 'Free'));
      fireEvent.click(sendButton());
      await act(async () => {
        await jest.advanceTimersByTimeAsync(COMPARISON_SEND_TIMEOUT_MS);
      });
      await act(async () => finish(true));

      expect(screen.getByText(FAILED)).toBeTruthy();
      expect(screen.queryByText('Sent to Claude.')).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it('does not report a stale send after a change', async () => {
    let finish: (sent: boolean) => void = () => undefined;
    onSend.mockImplementation(
      () => new Promise<boolean>((resolve) => (finish = resolve)),
    );
    open(set(1));
    fireEvent.click(radio(1, 'Literal'));
    fireEvent.click(sendButton());
    fireEvent.click(radio(1, 'Free'));
    await act(async () => finish(true));

    await waitFor(() =>
      expect(screen.queryByText('Sent to Claude.')).toBeNull(),
    );
  });
});
