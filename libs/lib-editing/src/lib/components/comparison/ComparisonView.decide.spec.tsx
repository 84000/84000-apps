import { fireEvent, render, screen, within } from '@testing-library/react';
import { columns, item, noFolios, set } from './comparison-set.fixture';
import type { ComparisonSet } from './comparison-set';
import { ComparisonView } from './ComparisonView';

const onSend = jest.fn<Promise<boolean>, [string]>();

const inItem = (n: number) =>
  within(screen.getByRole('article', { name: `Item ${n}` }));
const radio = (n: number, name: string) =>
  within(inItem(n).getByRole('radiogroup', { name: 'Options' })).getByRole(
    'radio',
    { name },
  ) as HTMLInputElement;
const textbox = (n: number, name: string) =>
  inItem(n).getByRole('textbox', { name }) as HTMLTextAreaElement;
const button = (n: number, name: string) =>
  inItem(n).getByRole('button', { name });
const sentDecisions = () => {
  const text = onSend.mock.calls.at(-1)?.[0] ?? '';
  return JSON.parse(text.split('```json\n')[1].split('\n```')[0]).decisions;
};
const send = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Send to Claude' }));
  await screen.findByText('Sent to Claude.');
};
const open = (comparison: ComparisonSet) =>
  render(
    <ComparisonView set={comparison} folioSource={noFolios} onSend={onSend} />,
  );

beforeAll(() => {
  Element.prototype.scrollIntoView = jest.fn();
});
beforeEach(() => onSend.mockReset().mockResolvedValue(true));

describe('ComparisonView: deciding', () => {
  it('chooses one option at a time, clears it, or marks none of these', async () => {
    open(set(1));

    fireEvent.click(radio(1, 'Literal'));
    fireEvent.click(radio(1, 'Free'));
    expect(radio(1, 'Literal').checked).toBe(false);
    expect(radio(1, 'Free').checked).toBe(true);
    fireEvent.click(button(1, 'Clear choice'));
    expect(radio(1, 'Free').checked).toBe(false);
    expect(document.activeElement).toBe(radio(1, 'Literal'));
    fireEvent.click(radio(1, 'None of these'));
    expect(radio(1, 'None of these').checked).toBe(true);

    await send();
    expect(sentDecisions()).toEqual([{ id: 'i1', none: true }]);
  });

  it('names an unlabelled option by its text and describes each by its note', () => {
    open({
      columns,
      items: [
        item(1, {
          cells: {
            en: {
              options: [
                { id: 'a', text: 'Plain text' },
                { id: 'b', label: 'Free', text: 'Other', note: 'looser' },
              ],
            },
          },
        }),
      ],
    });

    expect(radio(1, 'Plain text')).toBeTruthy();
    const description = (
      radio(1, 'Free').getAttribute('aria-describedby') ?? ''
    )
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent)
      .join(' ');
    expect(description).toBe('Other looser');
  });

  it('picks one action per item, replacing it, and clears it when picked again', async () => {
    open(
      set(1, {
        actions: [
          { id: 'keep', label: 'Keep' },
          { id: 'move', label: 'Move' },
        ],
      }),
    );
    const actions = within(inItem(1).getByRole('group', { name: 'Actions' }));
    const pressed = () =>
      actions
        .getAllByRole('button')
        .filter((b) => b.getAttribute('aria-pressed') === 'true')
        .map((b) => b.textContent);

    fireEvent.click(actions.getByRole('button', { name: 'Keep' }));
    fireEvent.click(actions.getByRole('button', { name: 'Move' }));
    expect(pressed()).toEqual(['Move']);
    fireEvent.click(actions.getByRole('button', { name: 'Move' }));
    expect(pressed()).toEqual([]);

    fireEvent.click(actions.getByRole('button', { name: 'Move' }));
    fireEvent.click(radio(1, 'Free'));
    await send();
    expect(sentDecisions()).toEqual([
      { id: 'i1', action: 'move', option: 'b' },
    ]);
  });

  it("edits a text cell's text in place, saves it and resets it", async () => {
    open({
      columns,
      editable: ['en'],
      items: [item(1, { cells: { en: { text: 'Agent text' } } })],
    });

    expect(inItem(1).queryByRole('textbox', { name: 'English' })).toBeNull();
    expect(button(1, 'Edit English').textContent).toBe('');
    fireEvent.click(button(1, 'Edit English'));
    expect(textbox(1, 'English').value).toBe('Agent text');
    expect(document.activeElement).toBe(textbox(1, 'English'));
    expect(
      inItem(1).queryByText('Agent text', { ignore: 'textarea' }),
    ).toBeNull();
    expect(
      inItem(1).queryByRole('button', { name: 'Edit English' }),
    ).toBeNull();

    expect(button(1, 'Save').textContent).toBe('');
    expect(button(1, 'Cancel').textContent).toBe('');
    fireEvent.change(textbox(1, 'English'), { target: { value: 'Mine' } });
    // The mark follows the saved edit, not the text as it is typed.
    expect(inItem(1).queryByText('Edited')).toBeNull();
    fireEvent.click(button(1, 'Save'));
    expect(inItem(1).queryByRole('textbox', { name: 'English' })).toBeNull();
    expect(inItem(1).getByText('Mine')).toBeTruthy();
    expect(inItem(1).getByText('Edited')).toBeTruthy();
    expect(document.activeElement).toBe(button(1, 'Edit English'));
    await send();
    expect(sentDecisions()).toEqual([{ id: 'i1', edits: { en: 'Mine' } }]);

    expect(button(1, 'Reset English').textContent).toBe('');
    fireEvent.click(button(1, 'Reset English'));
    expect(inItem(1).getByText('Agent text')).toBeTruthy();
    expect(inItem(1).queryByText('Edited')).toBeNull();
    await send();
    expect(sentDecisions()).toEqual([]);
  });

  it('cancels back to what was shown, and saves identical text unmarked', async () => {
    open({
      columns,
      editable: ['en'],
      items: [item(1, { cells: { en: { text: 'Agent text' } } })],
    });

    fireEvent.click(button(1, 'Edit English'));
    fireEvent.change(textbox(1, 'English'), { target: { value: 'Typed' } });
    fireEvent.click(button(1, 'Cancel'));
    expect(inItem(1).getByText('Agent text')).toBeTruthy();
    expect(inItem(1).queryByText('Edited')).toBeNull();

    fireEvent.click(button(1, 'Edit English'));
    fireEvent.change(textbox(1, 'English'), { target: { value: 'Saved' } });
    fireEvent.click(button(1, 'Save'));
    fireEvent.click(button(1, 'Edit English'));
    expect(textbox(1, 'English').value).toBe('Saved');
    expect(inItem(1).getByText('Edited')).toBeTruthy();
    fireEvent.change(textbox(1, 'English'), { target: { value: 'Later' } });
    fireEvent.click(button(1, 'Cancel'));
    expect(inItem(1).getByText('Saved')).toBeTruthy();
    expect(inItem(1).getByText('Edited')).toBeTruthy();

    fireEvent.click(button(1, 'Edit English'));
    fireEvent.change(textbox(1, 'English'), {
      target: { value: 'Agent text' },
    });
    fireEvent.click(button(1, 'Save'));
    expect(inItem(1).queryByText('Edited')).toBeNull();
    expect(
      inItem(1).queryByRole('button', { name: 'Reset English' }),
    ).toBeNull();
    await send();
    expect(sentDecisions()).toEqual([]);
  });

  it("edits the chosen option's text in place, keeping each option's edit", async () => {
    open(set(1, { editable: ['en'] }));

    expect(
      inItem(1).queryByRole('button', { name: 'Edit English' }),
    ).toBeNull();
    fireEvent.click(radio(1, 'Literal'));
    expect(
      inItem(1).getAllByRole('button', { name: 'Edit English' }),
    ).toHaveLength(1);
    fireEvent.click(button(1, 'Edit English'));
    fireEvent.change(textbox(1, 'English'), { target: { value: 'Mine' } });
    // Left open when another option is chosen: kept as if saved.
    fireEvent.click(radio(1, 'Free'));
    expect(inItem(1).queryByRole('textbox', { name: 'English' })).toBeNull();
    fireEvent.click(radio(1, 'Literal'));
    expect(inItem(1).getByText('Mine')).toBeTruthy();
    expect(inItem(1).getByText('Edited')).toBeTruthy();
    // Reopened, the saved edit stays marked.
    fireEvent.click(button(1, 'Edit English'));
    expect(inItem(1).getByText('Edited')).toBeTruthy();
    fireEvent.click(button(1, 'Cancel'));

    await send();
    expect(sentDecisions()).toEqual([
      { id: 'i1', option: 'a', edits: { en: 'Mine' } },
    ]);
  });

  it('sends a box left open as if saved, and closes it', async () => {
    open({
      columns,
      editable: ['en'],
      items: [item(1, { cells: { en: { text: 'Agent text' } } })],
    });

    fireEvent.click(button(1, 'Edit English'));
    fireEvent.change(textbox(1, 'English'), { target: { value: 'Draft' } });
    await send();
    expect(sentDecisions()).toEqual([{ id: 'i1', edits: { en: 'Draft' } }]);
    expect(inItem(1).queryByRole('textbox', { name: 'English' })).toBeNull();
    expect(inItem(1).getByText('Edited')).toBeTruthy();
    expect(await screen.findByText('Sent to Claude.')).toBeTruthy();
  });

  it('marks differences against the saved text', () => {
    open({
      columns,
      editable: ['en'],
      diff: ['bo', 'en'],
      items: [
        item(1, {
          cells: { bo: { text: 'same words' }, en: { text: 'other words' } },
        }),
      ],
    });

    expect(inItem(1).queryByText('Identical')).toBeNull();
    fireEvent.click(button(1, 'Edit English'));
    fireEvent.change(textbox(1, 'English'), {
      target: { value: 'same words' },
    });
    fireEvent.click(button(1, 'Save'));
    expect(inItem(1).getByText('Identical')).toBeTruthy();
    fireEvent.click(button(1, 'Reset English'));
    expect(inItem(1).queryByText('Identical')).toBeNull();
  });

  it('edits nothing loaded from a folio or in a column not listed', () => {
    open({
      columns: [...columns, { id: 'fr', label: 'French' }],
      editable: ['bo'],
      items: [
        item(1, {
          cells: {
            bo: { folio: { toh: 'toh1', folio: 1, side: 'a' } },
            fr: { text: 'Français' },
          },
        }),
        item(2, { cells: { en: { text: 'x' }, fr: { text: 'y' } } }),
      ],
    });

    for (const n of [1, 2]) {
      expect(inItem(n).queryByRole('button', { name: /^Edit / })).toBeNull();
      expect(inItem(n).queryAllByRole('textbox')).toHaveLength(1);
    }
  });

  it('keeps choices, actions, edits and comments across pages', async () => {
    open(set(12, { editable: ['en'], actions: [{ id: 'ok', label: 'OK' }] }));

    fireEvent.click(radio(2, 'Free'));
    fireEvent.click(button(2, 'Edit English'));
    fireEvent.change(textbox(2, 'English'), { target: { value: 'Edited 2' } });
    fireEvent.click(button(3, 'OK'));
    fireEvent.change(textbox(4, 'Comment'), { target: { value: ' Unsure ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    fireEvent.change(textbox(12, 'Comment'), { target: { value: 'Later' } });
    fireEvent.click(screen.getByRole('button', { name: 'Previous page' }));

    expect(radio(2, 'Free').checked).toBe(true);
    expect(inItem(2).getByText('Edited 2')).toBeTruthy();
    expect(button(3, 'OK').getAttribute('aria-pressed')).toBe('true');
    expect(textbox(4, 'Comment').value).toBe(' Unsure ');

    await send();
    expect(sentDecisions()).toEqual([
      { id: 'i2', option: 'b', edits: { en: 'Edited 2' } },
      { id: 'i3', action: 'ok' },
      { id: 'i4', comment: 'Unsure' },
      { id: 'i12', comment: 'Later' },
    ]);
  });
});
