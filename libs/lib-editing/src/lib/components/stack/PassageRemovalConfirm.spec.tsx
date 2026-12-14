import { act, fireEvent, render, screen } from '@testing-library/react';
import type { PassageReferences } from '@eightyfourthousand/data-access';

import { PassageRemovalConfirm } from './PassageRemovalConfirm';
import type { StackController } from './StackController';
import type {
  PassageRemovalConfirm as Confirm,
  PassageRemovalOptions,
} from './types';

const mockRead = jest.fn();
jest.mock('@eightyfourthousand/data-access', () => ({
  ...jest.requireActual('@eightyfourthousand/data-access'),
  createBrowserClient: () => ({}),
  readPassageReferences: (args: unknown) => mockRead(args),
}));

const none: PassageReferences = {
  links: [],
  commentMentions: [],
  alignments: [],
  folioAnnotations: [],
  comments: [],
};

const link = (
  kind: 'end-note-link' | 'mention',
  passageUuid: string,
  otherWork = false,
) => ({
  kind,
  annotationUuid: `a-${passageUuid}`,
  target: 't',
  passageUuid,
  passageLabel: `label ${passageUuid}`,
  workUuid: otherWork ? 'w-2' : 'w-1',
  workToh: otherWork ? 'toh9' : 'toh1',
  otherWork,
});

/** Mounts it on a controller, and hands back what it set. */
const mount = () => {
  let confirm: Confirm | null = null;
  const controller = {
    getMeta: (uuid: string) => ({ uuid, label: '1.4' }),
    setRemovalConfirm: (next: Confirm) => {
      confirm = next;
      return () => (confirm = null);
    },
  } as unknown as StackController;
  const view = render(<PassageRemovalConfirm controller={controller} />);
  return {
    ...view,
    ask: (uuids: string[], options?: PassageRemovalOptions) =>
      (confirm as Confirm)(uuids, options),
  };
};

beforeEach(() => mockRead.mockReset());

describe('PassageRemovalConfirm', () => {
  it('lets a delete go without asking when nothing points at it', async () => {
    mockRead.mockResolvedValue({ data: none });
    const { ask } = mount();

    await expect(ask(['p1', 'p2'])).resolves.toBe(true);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('lists what points at the passages, and deletes when told', async () => {
    mockRead.mockResolvedValue({
      data: {
        ...none,
        links: [
          link('end-note-link', 'p9'),
          link('mention', 'x1', true),
          link('mention', 'x2', true),
        ],
        alignments: [
          {
            uuid: 'al',
            target: 't',
            toh: '44',
            startFolio: '3.a',
            endFolio: '3.b',
          },
        ],
        comments: [{ threadUuid: 'c1', target: 't' }],
      },
    });
    const { ask } = mount();

    let answer: Promise<boolean> = Promise.resolve(false);
    await act(async () => {
      answer = ask(['p1', 'p2']);
    });
    const dialog = screen.getByRole('dialog', { name: 'Delete 2 passages' });
    expect(dialog.textContent).toContain('Endnote links (1)');
    expect(dialog.textContent).toContain('Links and mentions (2)');
    expect(dialog.textContent).toContain('1 other work included');
    expect(dialog.textContent).toContain('Tibetan alignment (1)');
    expect(dialog.textContent).toContain('Toh 44 · F.3.a–3.b');
    expect(dialog.textContent).toContain('Comment threads (1)');
    expect(dialog.textContent).not.toContain('Comment mentions');
    expect(
      screen
        .getByRole('link', { name: /Toh 9 · label x1/ })
        .getAttribute('href'),
    ).toBe('/entity/passage/x1');

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await expect(answer).resolves.toBe(true);
  });

  it('always asks for a menu delete, once read, and refuses on close', async () => {
    let read: (value: unknown) => void = () => undefined;
    mockRead.mockReturnValue(new Promise((resolve) => (read = resolve)));
    const { ask } = mount();

    let answer: Promise<boolean> = Promise.resolve(true);
    await act(async () => {
      answer = ask(['p1'], { always: true });
    });
    // Nothing to show until the references are read.
    expect(screen.queryByRole('dialog')).toBeNull();

    await act(async () => read({ data: none }));
    const dialog = screen.getByRole('dialog', { name: 'Delete passage 1.4' });
    expect(dialog.textContent).toContain('Nothing else points at it.');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await expect(answer).resolves.toBe(false);
  });

  it('cannot delete what folio annotations hold', async () => {
    mockRead.mockResolvedValue({
      data: { ...none, folioAnnotations: [{ uuid: 'f', target: 'p1' }] },
    });
    const { ask } = mount();

    await act(async () => {
      void ask(['p1']);
    });
    expect(screen.getByRole('alert').textContent).toContain(
      '1 folio annotation',
    );
    expect(
      (screen.getByRole('button', { name: 'Delete' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it('asks, and cannot delete, when the read fails', async () => {
    mockRead.mockResolvedValue({ error: 'Failed to read passages: down' });
    const { ask } = mount();

    let answer: Promise<boolean> = Promise.resolve(true);
    await act(async () => {
      answer = ask(['p1']);
    });
    expect(screen.getByRole('alert').textContent).toContain(
      'Couldn’t check what points at it',
    );
    expect(
      (screen.getByRole('button', { name: 'Delete' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await expect(answer).resolves.toBe(false);
  });

  it('drops a delete no longer wanted once its references are read', async () => {
    mockRead.mockResolvedValue({ data: none });
    const { ask } = mount();

    await expect(ask(['p1'], { current: () => false })).resolves.toBe(false);
    await expect(ask(['p1'], { current: () => true })).resolves.toBe(true);

    // Not asked about either, even with references to show.
    mockRead.mockResolvedValue({
      data: { ...none, comments: [{ threadUuid: 'c', target: 'p1' }] },
    });
    await act(async () => {
      await expect(ask(['p1'], { current: () => false })).resolves.toBe(false);
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('asks, and cannot delete, when the read throws', async () => {
    mockRead.mockRejectedValue(new Error('offline'));
    const { ask } = mount();

    let answer: Promise<boolean> = Promise.resolve(true);
    await act(async () => {
      answer = ask(['p1']);
    });
    expect(screen.getByRole('alert').textContent).toContain('offline');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await expect(answer).resolves.toBe(false);
  });

  it('counts a comment mentioning two of the passages once', async () => {
    mockRead.mockResolvedValue({
      data: {
        ...none,
        commentMentions: [
          { commentUuid: 'c', target: 'p1' },
          { commentUuid: 'c', target: 'p2' },
        ],
      },
    });
    const { ask } = mount();

    await act(async () => {
      void ask(['p1', 'p2']);
    });
    expect(screen.getByRole('dialog').textContent).toContain(
      'Comment mentions (1)',
    );
  });

  it('refuses a pending question when it goes away', async () => {
    let read: (value: unknown) => void = () => undefined;
    mockRead.mockReturnValue(new Promise((resolve) => (read = resolve)));
    const { ask, unmount } = mount();

    const reading = ask(['p1'], { always: true });
    unmount();
    read({ data: none });
    await expect(reading).resolves.toBe(false);
  });

  it('refuses an open question when it goes away', async () => {
    mockRead.mockResolvedValue({ data: none });
    const { ask, unmount } = mount();

    let answer: Promise<boolean> = Promise.resolve(true);
    await act(async () => {
      answer = ask(['p1'], { always: true });
    });
    unmount();
    await expect(answer).resolves.toBe(false);
  });
});
