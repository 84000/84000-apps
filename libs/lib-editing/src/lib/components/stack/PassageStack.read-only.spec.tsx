import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { PassageLoader } from '@eightyfourthousand/lib-doc-model';

import { PassageStack } from './PassageStack';
import { PassageStackController } from './PassageStackController';
import { createStackWorkDocument } from './stack-work';
import { flush, seeds, source } from './stack-controller.fixture';

// See PassageStackController.spec.ts — building the stack schema reaches
// `data-access/ssr` through two client barrels that leak it.
jest.mock('next/server', () => ({
  NextRequest: class {},
  NextResponse: class {},
}));
jest.mock('resend', () => ({ Resend: class {} }));
// The footer's image needs Next's loader.
jest.mock('@eightyfourthousand/design-system', () => ({
  ...jest.requireActual('@eightyfourthousand/design-system'),
  LotusPond: () => null,
}));

// jsdom lays nothing out, so the virtualizer would draw no rows. Draw them all.
jest.mock('@tanstack/react-virtual', () => ({
  measureElement: jest.fn(),
  useVirtualizer: ({
    count,
    getItemKey,
  }: {
    count: number;
    getItemKey: (index: number) => string;
  }) => ({
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        key: getItemKey(index),
        start: index * 100,
        end: (index + 1) * 100,
        size: 100,
      })),
    getTotalSize: () => count * 100,
    measureElement: () => undefined,
    measurementsCache: [],
    scrollToIndex: jest.fn(),
    scrollToOffset: jest.fn(),
  }),
}));

beforeAll(() => {
  // ProseMirror measures when it focuses; jsdom has no layout to measure.
  const rects = () => ({
    length: 0,
    item: () => null,
    [Symbol.iterator]: [][Symbol.iterator],
  });
  Range.prototype.getClientRects = rects as never;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
  global.ResizeObserver = class {
    observe = jest.fn();
    unobserve = jest.fn();
    disconnect = jest.fn();
  } as unknown as typeof ResizeObserver;
});

afterEach(() => {
  document.body.innerHTML = '';
});

/** A hydrated two-row stack, drawn: passages, or glossary rows. */
const setup = async (readOnly: boolean, { glossary = false } = {}) => {
  const all = seeds(2).map((entry) =>
    glossary ? { ...entry, meta: { ...entry.meta, type: 'glossary' } } : entry,
  );
  const work = createStackWorkDocument({
    workUuid: 'work-1',
    loader: new PassageLoader({ sources: [source(all)], buffer: 0 }),
  });
  work.seedSpine(all.map((entry) => entry.meta));
  const controller = new PassageStackController({
    work,
    readOnly,
    ...(glossary ? { rows: 'glossary' as const } : {}),
  });
  controller.setVisibleRange({ start: 0, end: 2 });
  await flush();
  const view = render(<PassageStack controller={controller} />);
  await act(flush);
  return { controller, view };
};

/** A press and release at the same point, as a click is. */
const press = (element: Element) => {
  element.dispatchEvent(
    new MouseEvent('mousedown', { bubbles: true, clientX: 5, clientY: 5 }),
  );
  element.dispatchEvent(
    new MouseEvent('mouseup', { bubbles: true, clientX: 5, clientY: 5 }),
  );
};

const editors = () => document.querySelectorAll('.ProseMirror');
const editable = () => document.querySelectorAll('[contenteditable="true"]');
const textOf = (uuid: string) =>
  document.querySelector(`[data-stack-passage="${uuid}"] .tiptap`) as Element;

describe('PassageStack read-only', () => {
  it('mounts no editor when a row is clicked', async () => {
    const { controller } = await setup(true);
    expect(textOf('p0')?.textContent).toBe('passage 0 text');

    await act(async () => press(textOf('p0')));
    await act(flush);

    expect(controller.getFocusedUuid()).toBeNull();
    expect(editors()).toHaveLength(0);
    expect(editable()).toHaveLength(0);
  });

  it('opens the reader label menu, not the editor one', async () => {
    await setup(true);
    const label = document.querySelector('[data-stack-passage="p1"] .labeled');

    await act(async () => {
      label?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    });

    expect(await screen.findByText('Copy Link')).toBeTruthy();
    expect(screen.getByText('Add Bookmark')).toBeTruthy();
    expect(screen.getByText('Suggest Revision')).toBeTruthy();
    expect(screen.queryByText('Edit Label')).toBeNull();
    expect(screen.queryByText('Delete')).toBeNull();
  });

  it('reopens on its options after closing on the revision form', async () => {
    await setup(true);
    const label = document.querySelector('[data-stack-passage="p1"] .labeled');
    const open = () =>
      act(async () => {
        label?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      });

    await open();
    await act(async () => {
      fireEvent.click(await screen.findByText('Suggest Revision'));
    });
    expect(screen.queryByText('Copy Link')).toBeNull();

    // Scrolling closes it without going through the menu's own close.
    await act(async () => {
      window.dispatchEvent(new Event('scroll'));
    });
    await open();

    expect(await screen.findByText('Copy Link')).toBeTruthy();
  });

  it('hides the move handles when switched to read-only, and back', async () => {
    const { controller } = await setup(false);
    const handles = () =>
      screen.queryAllByRole('button', { name: /Move passage/ });
    const editable = handles().length;
    expect(editable).toBeGreaterThan(0);

    await act(async () => controller.setReadOnly(true));
    await act(flush);
    expect(handles()).toHaveLength(0);

    await act(async () => controller.setReadOnly(false));
    await act(flush);
    expect(handles()).toHaveLength(editable);
  });

  it('turns live rows static when switched to read-only, and back', async () => {
    const { controller } = await setup(false);

    await act(async () => {
      controller.focusPassage('p0');
    });
    await waitFor(() => expect(editors().length).toBeGreaterThan(0));

    await act(async () => controller.setReadOnly(true));
    await act(flush);
    expect(editors()).toHaveLength(0);
    expect(textOf('p0')?.textContent).toBe('passage 0 text');

    await act(async () => controller.setReadOnly(false));
    await act(async () => {
      controller.focusPassage('p1');
    });
    await waitFor(() => expect(controller.getFocusedUuid()).toBe('p1'));
    await waitFor(() => expect(editors().length).toBeGreaterThan(0));
  });
});

describe('PassageStack glossary label menu', () => {
  const openLabelMenu = async () => {
    const label = document.querySelector('[data-stack-passage="p1"] .labeled');
    expect(label).not.toBeNull();
    await act(async () => {
      label?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    });
  };

  it('offers an editor Copy from Another Work, beside Copy Link and Delete', async () => {
    await setup(false, { glossary: true });
    await openLabelMenu();

    expect(await screen.findByText('Copy Link')).toBeTruthy();
    expect(screen.getByText('Delete')).toBeTruthy();
    expect(screen.getByText('Copy from Another Work')).toBeTruthy();
  });

  it('offers a reader no editing items', async () => {
    await setup(true, { glossary: true });
    await openLabelMenu();

    expect(screen.queryByText('Copy from Another Work')).toBeNull();
    expect(screen.queryByText('Delete')).toBeNull();
  });

  it('drops Copy from Another Work when the view turns read-only', async () => {
    const { controller } = await setup(false, { glossary: true });
    await act(async () => controller.setReadOnly(true));
    await act(flush);
    await openLabelMenu();

    expect(screen.queryByText('Copy from Another Work')).toBeNull();
  });
});
