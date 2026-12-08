import { act, fireEvent, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import type { Work } from '@eightyfourthousand/data-access';

import { EditorContextProvider, useEditorState } from './EditorProvider';
import type { EditorContextState, SaveReport } from './editor-context';
import { EditorHeader } from './EditorHeader';

// See PassageStackController.spec.ts — the client barrels leak
// `data-access/ssr`.
jest.mock('next/server', () => ({
  NextRequest: class {},
  NextResponse: class {},
}));
jest.mock('resend', () => ({ Resend: class {} }));
jest.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
}));
jest.mock('@eightyfourthousand/lib-instr', () => ({
  useFeatureFlagEnabled: () => false,
}));
jest.mock('@eightyfourthousand/lib-instr/static', () => ({
  isStaticFeatureEnabled: () => false,
}));
jest.mock('../shared/HoverCardProvider', () => ({
  HoverCardProvider: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('../shared/RestrictionWarning', () => ({
  RestrictionWarning: () => null,
}));
jest.mock('@eightyfourthousand/client-graphql', () => ({
  createGraphQLClient: jest.fn(() => ({ request: jest.fn() })),
  hasPermission: jest.fn(async () => true),
  getTranslationImprint: jest.fn(async () => undefined),
}));
jest.mock('@eightyfourthousand/data-access', () => ({
  ...jest.requireActual('@eightyfourthousand/data-access'),
  createBrowserClient: jest.fn(() => ({})),
}));
jest.mock('@eightyfourthousand/design-system', () => ({
  ...jest.requireActual('@eightyfourthousand/design-system'),
  toast: jest.fn(),
  Toaster: () => null,
}));

const work = {
  uuid: 'w1',
  title: 'Work',
  section: '',
  pages: 0,
  publicationDate: new Date(),
  publicationVersion: '0.0.0',
  restriction: false,
  toh: [],
} as unknown as Work;

// jsdom has no matchMedia, which the provider's mobile check reads.
window.matchMedia = ((query: string) => ({
  matches: false,
  media: query,
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
})) as unknown as typeof window.matchMedia;

let state: EditorContextState;

const Capture = () => {
  const editor = useEditorState();
  useEffect(() => {
    state = editor;
  });
  return null;
};

/** Whether the stack holds edits the last save did not write. */
let unsaved: boolean;
/** Answer the save in flight. */
let answer: (report: SaveReport) => void;

/** An editor with an edit, whose save waits for `answer`. */
const renderEdited = async () => {
  render(
    <EditorContextProvider work={work}>
      <EditorHeader />
      <Capture />
    </EditorContextProvider>,
  );
  await act(async () => undefined);
  act(() => {
    state.registerSaveHandler({
      save: () =>
        new Promise<SaveReport>((resolve) => {
          answer = resolve;
        }),
      isDirty: () => unsaved,
      unsavedChanges: () => (unsaved ? 1 : 0),
    });
    unsaved = true;
    state.dirtyStore.setDirty(true);
  });
};

/** Settle the save in flight, the stack holding `left` edits after it. */
const settle = async (report: SaveReport, left = false) => {
  await act(async () => {
    unsaved = left;
    answer(report);
  });
};

/** Whether the browser would ask before leaving. */
const asksBeforeLeaving = () => {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

const saveButton = () => screen.queryByRole('button', { name: 'Save' });
const savingButton = () => screen.queryByRole('button', { name: 'Saving' });

beforeEach(() => {
  unsaved = false;
});

describe('a save in flight', () => {
  it('keeps the button, disabled and saying so, until the save is stored', async () => {
    await renderEdited();
    act(() => {
      fireEvent.click(saveButton() as HTMLElement);
    });

    expect(savingButton()?.hasAttribute('disabled')).toBe(true);
    expect(saveButton()).toBeNull();

    await settle({ outcome: 'saved' });
    expect(savingButton()).toBeNull();
    expect(saveButton()).toBeNull();
  });

  it('shows a save that the button did not start', async () => {
    await renderEdited();
    let saved: Promise<void> = Promise.resolve();
    act(() => {
      saved = state.save();
    });

    expect(savingButton()?.hasAttribute('disabled')).toBe(true);

    await settle({ outcome: 'saved' });
    await act(() => saved);
    expect(savingButton()).toBeNull();
  });

  it('keeps the button after a failed save', async () => {
    await renderEdited();
    act(() => {
      fireEvent.click(saveButton() as HTMLElement);
    });

    await settle({ outcome: 'failed' }, true);
    expect(saveButton()?.hasAttribute('disabled')).toBe(false);
  });

  it('keeps the button after a refused save', async () => {
    await renderEdited();
    act(() => {
      fireEvent.click(saveButton() as HTMLElement);
    });

    await settle(
      { outcome: 'conflict', conflict: { passages: ['1.4'] } },
      true,
    );
    expect(saveButton()?.hasAttribute('disabled')).toBe(false);
    expect(asksBeforeLeaving()).toBe(true);
  });

  it('keeps the button for edits made while it ran', async () => {
    await renderEdited();
    act(() => {
      fireEvent.click(saveButton() as HTMLElement);
    });

    await settle({ outcome: 'saved' }, true);
    expect(saveButton()?.hasAttribute('disabled')).toBe(false);
  });

  it('asks before leaving until the save is stored', async () => {
    await renderEdited();
    expect(asksBeforeLeaving()).toBe(true);

    act(() => {
      fireEvent.click(saveButton() as HTMLElement);
    });
    // Even once the stack reports nothing left to save: the server does not
    // have the edits yet.
    act(() => {
      unsaved = false;
      state.dirtyStore.setDirty(false);
    });
    expect(savingButton()).not.toBeNull();
    expect(asksBeforeLeaving()).toBe(true);

    await settle({ outcome: 'saved' });
    expect(asksBeforeLeaving()).toBe(false);
  });
});
