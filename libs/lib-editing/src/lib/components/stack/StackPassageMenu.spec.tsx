import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { StackPassageMenu } from './StackPassageMenu';
import type { StackController } from './StackController';

// See PassageStackController.spec.ts — the stack's barrels reach
// `data-access/ssr`, which leaks these.
jest.mock('next/server', () => ({
  NextRequest: class {},
  NextResponse: class {},
}));
jest.mock('resend', () => ({ Resend: class {} }));

// Radix's Select needs what jsdom lacks; see Titles.spec.tsx.
beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => undefined;
  Element.prototype.releasePointerCapture = () => undefined;
  Element.prototype.scrollIntoView = () => undefined;
  global.ResizeObserver = class {
    observe() {
      return undefined;
    }
    unobserve() {
      return undefined;
    }
    disconnect() {
      return undefined;
    }
  };
});

afterEach(cleanup);

const TARGET = { uuid: 'p1', rect: { top: 0, left: 0, width: 1, height: 1 } };

const setup = (type: string) => {
  const setType = jest.fn().mockReturnValue(true);
  const controller = {
    getMeta: (uuid: string) => ({ uuid, label: '1.4', type }),
    setType,
    // The menu mounts the delete warning, which registers itself here.
    setRemovalConfirm: () => () => undefined,
  } as unknown as StackController;
  const onClose = jest.fn();
  const view = render(
    <StackPassageMenu
      controller={controller}
      target={TARGET}
      onClose={onClose}
    />,
  );
  // Choosing a dialog closes the menu, which the stack does by clearing it.
  const openDialog = async () => {
    await userEvent.click(screen.getByText('Change type…'));
    view.rerender(
      <StackPassageMenu
        controller={controller}
        target={null}
        onClose={onClose}
      />,
    );
    await act(async () => undefined);
  };
  return { setType, openDialog };
};

describe('StackPassageMenu change type', () => {
  it.each(['endnotes', 'abbreviations', 'endnotesHeader'])(
    'offers no type change for %s',
    (type) => {
      setup(type);
      expect(screen.getByText('Edit Label')).toBeTruthy();
      expect(screen.queryByText('Change type…')).toBeNull();
    },
  );

  it("lists the tab's body types with the current one marked", async () => {
    const { openDialog } = setup('translation');
    await openDialog();
    await userEvent.click(
      screen.getByRole('combobox', { name: 'Passage type' }),
    );

    expect(
      screen.getAllByRole('option').map((option) => option.textContent),
    ).toEqual([
      'Appendix',
      'Colophon',
      'Homage',
      'Prelude',
      'Prologue',
      'Translation (current)',
    ]);
  });

  it("lists only the tab's header types for a header", async () => {
    const { openDialog } = setup('summaryHeader');
    await openDialog();
    await userEvent.click(
      screen.getByRole('combobox', { name: 'Passage type' }),
    );

    expect(
      screen.getAllByRole('option').map((option) => option.textContent),
    ).toEqual([
      'Acknowledgment header',
      'Introduction header',
      'Summary header (current)',
    ]);
  });

  it('marks a stored type with trailing whitespace as current', async () => {
    const { openDialog } = setup('translation ');
    await openDialog();
    expect(
      screen.getByRole('button', { name: 'Save' }).hasAttribute('disabled'),
    ).toBe(true);
    await userEvent.click(
      screen.getByRole('combobox', { name: 'Passage type' }),
    );
    expect(
      screen.getByRole('option', { name: 'Translation (current)' }),
    ).toBeTruthy();
  });

  it('changes the type through the controller', async () => {
    const { openDialog, setType } = setup('translation');
    await openDialog();
    const save = screen.getByRole('button', { name: 'Save' });
    expect(save.hasAttribute('disabled')).toBe(true);

    await userEvent.click(
      screen.getByRole('combobox', { name: 'Passage type' }),
    );
    await userEvent.click(screen.getByRole('option', { name: 'Colophon' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(setType).toHaveBeenCalledWith('p1', 'colophon');
  });
});
