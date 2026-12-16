// In the entry panel, a user with editor.admin may edit
// the text of a shared name in any group; others see it as shared and
// read-only; a failed save says so.
import { type ReactNode, useContext, useSyncExternalStore } from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import type {
  GlossaryEntry,
  GlossaryEntryName,
} from '@eightyfourthousand/data-access';

import { EditorContext } from '../editor/editor-context';
import { GlossaryEntryNames } from './GlossaryEntryNames';
import { useGlossaryEntrySaves } from './GlossaryEntrySaves';
import type { StackController } from './StackController';

// See PassageStackController.spec.ts — the stack's barrels reach
// `data-access/ssr`, which leaks these.
jest.mock('next/server', () => ({
  NextRequest: class {},
  NextResponse: class {},
}));
jest.mock('resend', () => ({ Resend: class {} }));

const mockSave = jest.fn();
const mockShared = jest.fn();
const mockRead = jest.fn();
const mockReusable = jest.fn();
jest.mock('@eightyfourthousand/data-access', () => ({
  ...jest.requireActual('@eightyfourthousand/data-access'),
  createBrowserClient: () => ({}),
  saveGlossaryEntry: (args: unknown) => mockSave(args),
  getGlossaryEntry: (args: unknown) => mockRead(args),
  getGlossaryEntrySharedNames: (args: unknown) => mockShared(args),
  getReusableNames: (args: unknown) => mockReusable(args),
}));

const name = (
  content: string,
  language: string,
  overrides: Partial<GlossaryEntryName> = {},
): GlossaryEntryName => ({
  glossaryUuid: `g-${content}`,
  nameUuid: `n-${content}`,
  nameAuthorityUuid: 'a1',
  language,
  content,
  contentTransformed: null,
  termType: null,
  attestation: null,
  ...overrides,
});

const MAIN = name('Ābhāsvara', 'en', { termType: 'translationMain' });
const ALTERNATIVE = name('radiant gods', 'en', {
  termType: 'translationAlternative',
});
const TIBETAN = name("'od gsal", 'Bo-Ltn', {
  contentTransformed: 'འོད་གསལ།',
});
const SANSKRIT = name('Ābhāsvara deva', 'Sa-Ltn');
const PALI = name('Ābhassara', 'Pi-Ltn');
const ALL = [MAIN, ALTERNATIVE, TIBETAN, SANSKRIT, PALI];
const ALL_SHARED = ALL.map((n) => n.nameUuid);

const entryOf = (names: GlossaryEntryName[]): GlossaryEntry => ({
  uuid: 'e1',
  workUuid: 'w1',
  authorityUuid: 'a1',
  definition: null,
  definitionRend: null,
  glossMode: 'match',
  names,
});

const fakeController = (entry: GlossaryEntry) => {
  let held = entry;
  let version = 0;
  const listeners = new Set<() => void>();
  return {
    getGlossaryEntry: () => held,
    isReadOnly: () => false,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getVersion: () => version,
    settleGlossaryEntry: (_: string, next: GlossaryEntry) => {
      held = next;
      version += 1;
      listeners.forEach((listener) => listener());
    },
  } as unknown as StackController;
};

const Harness = ({ controller }: { controller: StackController }) => {
  useSyncExternalStore(controller.subscribe, controller.getVersion);
  const entry = controller.getGlossaryEntry('e1') as GlossaryEntry;
  const saves = useGlossaryEntrySaves(controller, entry);
  return <GlossaryEntryNames entry={entry} saves={saves} readOnly={false} />;
};

/** An editor context whose `canAdminister` answers `admin`. */
const WithEditor = ({
  admin,
  children,
}: {
  admin: boolean;
  children: ReactNode;
}) => {
  const state = useContext(EditorContext);
  return (
    <EditorContext.Provider
      value={{
        ...state,
        readOnly: false,
        editPermitted: true,
        canEdit: async () => true,
        canAdminister: async () => admin,
      }}
    >
      {children}
    </EditorContext.Provider>
  );
};

const setup = async ({
  admin,
  names = ALL,
  shared = ALL_SHARED,
}: {
  admin: boolean;
  names?: GlossaryEntryName[];
  shared?: string[];
}) => {
  mockShared.mockResolvedValue(new Set(shared));
  const controller = fakeController(entryOf(names));
  render(
    <WithEditor admin={admin}>
      <Harness controller={controller} />
    </WithEditor>,
  );
  // Let the shared-names read and the permission check answer.
  await act(async () => undefined);
  await act(async () => undefined);
  return controller;
};

const row = (content: string) =>
  document.querySelector(`[data-glossary-name="${content}"]`) as HTMLElement;

const savedNames = (call = 0) =>
  mockSave.mock.calls[call][0].after.names as GlossaryEntryName[];

const editTo = async (from: string, to: string, input?: HTMLElement) => {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: `Edit ${from}` }));
  });
  fireEvent.change(input ?? screen.getByDisplayValue(from), {
    target: { value: to },
  });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  });
};

beforeAll(() => {
  // Radix Select reaches for these, which jsdom lacks.
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.releasePointerCapture = () => undefined;
  Element.prototype.scrollIntoView = () => undefined;
});

beforeEach(() => {
  mockSave.mockReset();
  mockShared.mockReset();
  mockRead.mockReset();
  mockReusable.mockReset();
  mockReusable.mockResolvedValue([]);
  mockSave.mockImplementation(
    async ({ after }: { after: { names: GlossaryEntryName[] } }) => ({
      success: true,
      entries: [entryOf(after.names)],
    }),
  );
});

describe('Editing shared names in the entry panel', () => {
  // Criterion 1: an admin edits any name in any group, shared or not.
  it('offers an admin an edit button on a shared name in every group', async () => {
    await setup({ admin: true });
    for (const n of ALL) {
      expect({
        name: n.content,
        edit: !!screen.queryByRole('button', { name: `Edit ${n.content}` }),
      }).toEqual({ name: n.content, edit: true });
    }
  });

  it('an admin renames a shared main English name, saving only that name’s text', async () => {
    await setup({ admin: true });
    await editTo('Ābhāsvara', 'Ābhāsvara (the heaven)');

    expect(mockSave).toHaveBeenCalledTimes(1);
    const names = savedNames();
    expect(
      names.find((n) => n.glossaryUuid === MAIN.glossaryUuid),
    ).toMatchObject({ content: 'Ābhāsvara (the heaven)', language: 'en' });
    for (const other of ALL.slice(1)) {
      expect(
        names.find((n) => n.glossaryUuid === other.glossaryUuid),
      ).toMatchObject({ content: other.content });
    }
    expect(row('Ābhāsvara (the heaven)')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('an admin renames a shared alternative, Sanskrit and Pali name', async () => {
    const cases: [GlossaryEntryName, string][] = [
      [ALTERNATIVE, 'shining gods'],
      [SANSKRIT, 'Ābhāsvarā devāḥ'],
      [PALI, 'Ābhassarā devā'],
    ];
    for (const [n, to] of cases) {
      cleanup();
      mockSave.mockClear();
      await setup({ admin: true });
      await editTo(n.content, to);
      expect(mockSave).toHaveBeenCalledTimes(1);
      expect(
        savedNames().find((x) => x.glossaryUuid === n.glossaryUuid),
      ).toMatchObject({ content: to, language: n.language });
    }
  });

  it('an admin renames a shared Tibetan name, entered as Wylie', async () => {
    await setup({ admin: true });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: "Edit 'od gsal" }));
    });
    fireEvent.change(screen.getByLabelText('Tibetan name in script or Wylie'), {
      target: { value: 'lha' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });
    expect(mockSave).toHaveBeenCalledTimes(1);
    expect(
      savedNames().find((x) => x.glossaryUuid === TIBETAN.glossaryUuid),
    ).toMatchObject({ language: 'Bo-Ltn', content: 'lha' });
    expect(
      savedNames().find((x) => x.glossaryUuid === TIBETAN.glossaryUuid)
        ?.contentTransformed,
    ).toMatch(/^ལྷ/);
  });

  // Criterion 3: without editor.admin, shared names stay read-only.
  it('shows a non-admin each shared name with the Shared badge and no edit button', async () => {
    await setup({ admin: false });
    for (const n of ALL) {
      expect({
        name: n.content,
        badge: !!row(n.content).querySelector('[data-glossary-name-shared]'),
        edit: !!screen.queryByRole('button', { name: `Edit ${n.content}` }),
      }).toEqual({ name: n.content, badge: true, edit: false });
    }
  });

  it('a non-admin still edits an unshared name', async () => {
    await setup({ admin: false, shared: [SANSKRIT.nameUuid] });
    expect(
      screen.queryByRole('button', { name: 'Edit Ābhāsvara deva' }),
    ).toBeNull();
    await editTo('radiant gods', 'shining gods');
    expect(
      savedNames().find((x) => x.glossaryUuid === ALTERNATIVE.glossaryUuid),
    ).toMatchObject({ content: 'shining gods' });
  });

  // Criterion 5: a failed save says so.
  it('a refused or failed rename shows an alert, not the old name silently', async () => {
    const refusals = [
      {
        success: false,
        reason: 'forbidden',
        error: 'not allowed',
        outcomeUnknown: false,
      },
      {
        success: false,
        reason: 'failed',
        error: 'Nothing was saved: boom',
        outcomeUnknown: false,
      },
      {
        success: false,
        reason: 'invalid',
        error: 'bad name',
        outcomeUnknown: false,
      },
    ];
    for (const refusal of refusals) {
      cleanup();
      mockSave.mockReset();
      mockSave.mockResolvedValue(refusal);
      await setup({ admin: false, shared: [] });
      await editTo('Ābhāsvara', 'Ābhāsvara (the deity)');
      expect(mockSave).toHaveBeenCalledTimes(1);
      expect({
        reason: refusal.reason,
        alert: screen.queryAllByRole('alert').length > 0,
      }).toEqual({ reason: refusal.reason, alert: true });
    }
  });

  it('an admin rename of a shared name that the save refuses shows an alert', async () => {
    mockSave.mockResolvedValue({
      success: false,
      reason: 'forbidden',
      error: 'not allowed',
      outcomeUnknown: false,
    });
    await setup({ admin: true });
    await editTo('Ābhāsvara', 'Ābhāsvara (the heaven)');
    expect(mockSave).toHaveBeenCalledTimes(1);
    expect(screen.queryAllByRole('alert').length).toBeGreaterThan(0);
  });
});
