import { renderHook } from '@testing-library/react';
import { toast } from '@eightyfourthousand/design-system';

import type { PassageStackController } from './PassageStackController';
import { useStackSelection } from './useStackSelection';

jest.mock('@eightyfourthousand/design-system', () => ({ toast: jest.fn() }));

/** Two rows; the first has a Tibetan column, as in Compare. */
const rows = () => {
  document.body.innerHTML = `
    <div data-stack-passage="a">
      <p id="text">translation</p>
      <div data-compare-source=""><span id="tibetan">བོད་</span></div>
    </div>
    <div data-stack-passage="b"><p id="next">next</p></div>
  `;
  const next = document.getElementById('next') as HTMLElement;
  document.elementFromPoint = jest.fn(() => next);
};

const controller = () =>
  ({
    clearPassageSelection: jest.fn(),
    hasPassageSelection: jest.fn(() => false),
    getPassageSelection: jest.fn(() => null),
    getFocusedUuid: jest.fn(() => 'a'),
    setPassageSelection: jest.fn(),
  }) as unknown as PassageStackController & {
    setPassageSelection: jest.Mock;
  };

/** Shift-click an element; returns whether the default was prevented. */
const shiftClick = (id: string) =>
  !(document.getElementById(id) as HTMLElement).dispatchEvent(
    new MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
      button: 0,
      shiftKey: true,
    }),
  );

/** Press on an element and drag down onto the next row. */
const drag = (id: string) => {
  const target = document.getElementById(id) as HTMLElement;
  target.dispatchEvent(
    new MouseEvent('mousedown', {
      bubbles: true,
      button: 0,
      clientX: 10,
      clientY: 10,
    }),
  );
  target.dispatchEvent(
    new MouseEvent('mousemove', {
      bubbles: true,
      buttons: 1,
      clientX: 10,
      clientY: 60,
    }),
  );
};

describe('useStackSelection', () => {
  it('selects the passages a drag crosses', () => {
    rows();
    const stack = controller();
    renderHook(() => useStackSelection(stack));

    drag('text');

    expect(stack.setPassageSelection).toHaveBeenCalledWith('a', 'b');
  });

  it('selects from the focused passage to a shift-clicked one', () => {
    rows();
    const stack = controller();
    renderHook(() => useStackSelection(stack));

    expect(shiftClick('next')).toBe(true);
    expect(stack.setPassageSelection).toHaveBeenCalledWith('a', 'b');
  });

  it('leaves a shift-click inside the focused passage to the editor', () => {
    rows();
    const stack = controller();
    renderHook(() => useStackSelection(stack));

    expect(shiftClick('text')).toBe(false);
    expect(stack.setPassageSelection).not.toHaveBeenCalled();
  });

  it('moves the focus of a passage selection with Shift and an arrow', () => {
    const stack = {
      ...controller(),
      hasPassageSelection: jest.fn(() => true),
      getPassageSelection: jest.fn(() => ({ anchorUuid: 'a', focusUuid: 'b' })),
      extendPassageSelection: jest.fn(),
    } as unknown as PassageStackController & {
      extendPassageSelection: jest.Mock;
    };
    renderHook(() => useStackSelection(stack));

    const key = (key: string, shiftKey = true) =>
      document.dispatchEvent(
        new KeyboardEvent('keydown', { key, shiftKey, cancelable: true }),
      );
    expect(key('ArrowUp')).toBe(false);
    key('ArrowRight');
    key('ArrowDown', false);

    expect(stack.extendPassageSelection.mock.calls).toEqual([
      ['b', -1],
      ['b', 1],
    ]);
  });

  it('leaves a drag from the Tibetan column to the browser', () => {
    rows();
    const stack = controller();
    renderHook(() => useStackSelection(stack));

    drag('tibetan');

    expect(stack.setPassageSelection).not.toHaveBeenCalled();
  });
});

describe('the undo offered after deleting passages', () => {
  /** Delete two selected passages; returns the toast's Undo and the stack. */
  const deleteTwo = async () => {
    const log = { last: { kind: 'delete' } as unknown };
    const stack = {
      clearPassageSelection: jest.fn(),
      hasPassageSelection: jest.fn(() => true),
      selectedUuids: jest.fn(() => ['a', 'b']),
      deletePassageSelection: jest.fn(async () => true),
      undo: jest.fn(),
      work: { log: { peekUndo: () => log.last } },
    } as unknown as PassageStackController & { undo: jest.Mock };
    renderHook(() => useStackSelection(stack));
    (toast as unknown as jest.Mock).mockClear();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete' }));
    await Promise.resolve();
    const undo = (toast as unknown as jest.Mock).mock.calls[0][1].action
      .onClick;
    return { stack, log, undo: undo as () => void };
  };

  it('undoes the delete', async () => {
    const { stack, undo } = await deleteTwo();
    undo();
    expect(stack.undo).toHaveBeenCalled();
  });

  it('does nothing once something else was done since', async () => {
    const { stack, log, undo } = await deleteTwo();
    log.last = { kind: 'text' };
    undo();
    expect(stack.undo).not.toHaveBeenCalled();
  });
});

describe('cutting passages', () => {
  /** Cut with Cmd+X while `selected` returns the selection over time. */
  const cut = async (selected: () => string[], write: () => Promise<void>) => {
    const stack = {
      clearPassageSelection: jest.fn(),
      hasPassageSelection: jest.fn(() => true),
      selectedUuids: jest.fn(selected),
      serializePassageSelection: jest.fn(() => ({ text: 't', html: 'h' })),
      deletePassageSelection: jest.fn(async () => true),
    } as unknown as PassageStackController & {
      deletePassageSelection: jest.Mock;
    };
    Object.assign(navigator, {
      clipboard: { write: jest.fn(write), writeText: jest.fn(write) },
    });
    (globalThis as { ClipboardItem?: unknown }).ClipboardItem = class {};
    renderHook(() => useStackSelection(stack));
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'x', metaKey: true }),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    return stack;
  };

  it('deletes what it copied once it is on the clipboard', async () => {
    const stack = await cut(
      () => ['a', 'b'],
      async () => undefined,
    );
    expect(stack.deletePassageSelection).toHaveBeenCalled();
  });

  it('deletes nothing when the clipboard could not be written', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const stack = await cut(
      () => ['a', 'b'],
      async () => {
        throw new Error('denied');
      },
    );
    expect(stack.deletePassageSelection).not.toHaveBeenCalled();
  });

  it('deletes nothing when the selection moved on meanwhile', async () => {
    const selections = [['a', 'b'], ['c']];
    const stack = await cut(
      () => selections.shift() ?? ['c'],
      async () => undefined,
    );
    expect(stack.deletePassageSelection).not.toHaveBeenCalled();
  });
});
