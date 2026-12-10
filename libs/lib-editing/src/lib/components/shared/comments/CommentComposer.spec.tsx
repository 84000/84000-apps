import type { CommentMention } from '@eightyfourthousand/data-access';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { CommentComposer } from './CommentComposer';

const MENTION: CommentMention = {
  uuid: 'm1',
  workUuid: 'w1',
  toh: 'toh3887',
  passageLabel: '2.7.12',
  label: 'Toh 3887, 2.7.12',
};

const editing = (onSubmit: jest.Mock) =>
  render(
    <CommentComposer
      initialValue="<p>See</p>"
      initialMentions={[MENTION]}
      submitLabel="Save"
      onSubmit={onSubmit}
    />,
  );

describe('CommentComposer', () => {
  it('leaves unchanged mentions out of an edit of the text', async () => {
    const onSubmit = jest.fn();
    editing(onSubmit);

    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'See also' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });

    expect(onSubmit).toHaveBeenCalledWith('<p>See also</p>', undefined);
  });

  it('sends the mentions when one is removed', async () => {
    const onSubmit = jest.fn();
    editing(onSubmit);

    fireEvent.click(
      screen.getByRole('button', { name: 'Remove mention Toh 3887, 2.7.12' }),
    );
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });

    expect(onSubmit).toHaveBeenCalledWith('<p>See</p>', []);
  });

  it('keeps the draft and shows why when the write fails', async () => {
    const onSubmit = jest.fn().mockRejectedValue(new Error('No work found'));
    editing(onSubmit);

    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'See also' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });

    expect(screen.getByRole('alert').textContent).toBe('No work found');
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe(
      'See also',
    );
    expect(screen.getByText('Toh 3887, 2.7.12')).toBeTruthy();
  });
});
