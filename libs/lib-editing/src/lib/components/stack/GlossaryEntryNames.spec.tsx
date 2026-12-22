import { useSyncExternalStore } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type {
  GlossaryEntry,
  GlossaryEntryName,
} from '@eightyfourthousand/data-access';
import { toEwtsWithWarnings } from '@eightyfourthousand/lib-tibetan';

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

const MAIN = name('Indra', 'en', { termType: 'translationMain' });
const ALTERNATIVE = name('lord of gods', 'en', {
  termType: 'translationAlternative',
});
const TIBETAN = name('brgya byin', 'Bo-Ltn', {
  contentTransformed: 'བརྒྱ་བྱིན།',
  attestation: 'attestedSource',
});
const SANSKRIT = name('Śakra', 'Sa-Ltn');
const OTHER = name('Taishakuten', 'ja');

const entryOf = (names: GlossaryEntryName[]): GlossaryEntry => ({
  uuid: 'e1',
  workUuid: 'w1',
  authorityUuid: 'a1',
  definition: null,
  definitionRend: null,
  glossMode: 'match',
  names,
});

const fakeController = (entry: GlossaryEntry, readOnly: boolean) => {
  let held = entry;
  let version = 0;
  const listeners = new Set<() => void>();
  return {
    getGlossaryEntry: () => held,
    isReadOnly: () => readOnly,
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

const Harness = ({
  controller,
  readOnly,
}: {
  controller: StackController;
  readOnly: boolean;
}) => {
  useSyncExternalStore(controller.subscribe, controller.getVersion);
  const entry = controller.getGlossaryEntry('e1') as GlossaryEntry;
  const saves = useGlossaryEntrySaves(controller, entry);
  return <GlossaryEntryNames entry={entry} saves={saves} readOnly={readOnly} />;
};

const setup = async ({
  names = [MAIN, ALTERNATIVE, TIBETAN, SANSKRIT],
  readOnly = false,
  shared = [] as string[] | null,
} = {}) => {
  mockShared.mockResolvedValue(shared && new Set(shared));
  const controller = fakeController(entryOf(names), readOnly);
  render(<Harness controller={controller} readOnly={readOnly} />);
  await act(async () => undefined);
  return controller;
};

const group = (kind: string, language?: string) =>
  document.querySelector(
    `[data-glossary-name-group="${kind}"]${language ? `[data-language="${language}"]` : ''}`,
  ) as HTMLElement;

const row = (content: string) =>
  document.querySelector(`[data-glossary-name="${content}"]`) as HTMLElement;

const savedNames = (call = 0) =>
  mockSave.mock.calls[call][0].after.names as GlossaryEntryName[];

/** Choose an attestation through its select, by keyboard. */
const chooseAttestation = async (of: string, label: string) => {
  await act(async () => {
    fireEvent.keyDown(screen.getByLabelText(`Attestation of ${of}`), {
      key: 'Enter',
    });
  });
  await act(async () => {
    fireEvent.keyDown(screen.getByRole('option', { name: label }), {
      key: 'Enter',
    });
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

describe('GlossaryEntryNames', () => {
  it('shows each group with its names, Tibetan as script and Wylie', async () => {
    await setup();
    expect(group('main').textContent).toContain('Indra');
    expect(group('alternatives').textContent).toContain('lord of gods');
    expect(group('alternatives').textContent).toContain(
      'Readers never see these names',
    );
    const tibetan = group('language', 'Bo-Ltn');
    expect(tibetan.textContent).toContain('བརྒྱ་བྱིན།');
    expect(tibetan.textContent).toContain('brgya byin');
    expect(group('language', 'Sa-Ltn').textContent).toContain('Śakra');
  });

  it('lets the main name be edited but not removed', async () => {
    await setup();
    expect(screen.getByRole('button', { name: 'Edit Indra' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Remove Indra' })).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Edit Indra' }));
    });
    fireEvent.change(screen.getByDisplayValue('Indra'), {
      target: { value: 'Śakra the god' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });
    expect(savedNames()[0]).toMatchObject({
      glossaryUuid: 'g-Indra',
      content: 'Śakra the god',
    });
  });

  it('refuses an emptied main name, keeping the one it has', async () => {
    const controller = await setup();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Edit Indra' }));
    });
    fireEvent.change(screen.getByDisplayValue('Indra'), {
      target: { value: '   ' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });
    expect(mockSave).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toContain(
      'Enter the name first.',
    );
    const mains = (
      controller.getGlossaryEntry('e1') as GlossaryEntry
    ).names.filter((n) => n.termType === 'translationMain');
    expect(mains).toHaveLength(1);
    expect(mains[0].content).toBe('Indra');
  });

  it('removes an alternative, saving the names without it', async () => {
    await setup();
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Remove lord of gods' }),
      );
    });
    expect(savedNames().map((n) => n.content)).toEqual([
      'Indra',
      'brgya byin',
      'Śakra',
    ]);
    expect(row('lord of gods')).toBeNull();
  });

  it('removes through a trash icon button that has no text', async () => {
    await setup();
    const remove = screen.getByRole('button', { name: 'Remove lord of gods' });
    expect(remove.tagName).toBe('BUTTON');
    expect(remove.textContent).toBe('');
    expect(remove.querySelector('svg')).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: /^(Remove|Delete)$/ }),
    ).toBeNull();
    await act(async () => {
      fireEvent.click(remove);
    });
    expect(savedNames().map((n) => n.content)).not.toContain('lord of gods');
    expect(
      screen.queryByRole('button', { name: 'Remove lord of gods' }),
    ).toBeNull();
  });

  it('adds with a check icon button and cancels with an x icon button', async () => {
    await setup();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /an alternative/ }));
    });
    const input = screen.getByLabelText(/New English alternatives name/);
    fireEvent.change(input, { target: { value: 'never saved' } });
    for (const label of ['Add', 'Cancel']) {
      const icon = screen.getByRole('button', { name: label });
      expect(icon.textContent).toBe('');
      expect(icon.querySelector('svg')).toBeTruthy();
    }
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    });
    expect(mockSave).not.toHaveBeenCalled();
    expect(screen.queryByLabelText(/New English alternatives name/)).toBeNull();
    expect(row('never saved')).toBeNull();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /an alternative/ }));
    });
    fireEvent.change(screen.getByLabelText(/New English alternatives name/), {
      target: { value: 'saved by check' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    });
    expect(mockSave).toHaveBeenCalledTimes(1);
    expect(savedNames().at(-1)).toMatchObject({ content: 'saved by check' });
    expect(screen.queryByLabelText(/New English alternatives name/)).toBeNull();
    expect(row('saved by check')).toBeTruthy();
  });

  it('edits with a check icon button and cancels with an x icon button', async () => {
    await setup();
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Edit lord of gods' }),
      );
    });
    const input = screen.getByDisplayValue('lord of gods');
    fireEvent.change(input, { target: { value: 'lord of heaven' } });
    for (const label of ['Save', 'Cancel']) {
      const icon = screen.getByRole('button', { name: label });
      expect(icon.textContent).toBe('');
      expect(icon.querySelector('svg')).toBeTruthy();
    }
    expect(screen.queryByRole('button', { name: 'Add' })).toBeNull();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    });
    expect(mockSave).not.toHaveBeenCalled();
    expect(row('lord of gods')).toBeTruthy();
    expect(row('lord of heaven')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();

    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Edit lord of gods' }),
      );
    });
    fireEvent.change(screen.getByDisplayValue('lord of gods'), {
      target: { value: 'lord of heaven' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });
    expect(mockSave).toHaveBeenCalledTimes(1);
    expect(
      savedNames().find((n) => n.glossaryUuid === 'g-lord of gods'),
    ).toMatchObject({ content: 'lord of heaven' });
  });

  it('puts the attestation select on its own line under the name', async () => {
    await setup();
    const picker = screen.getByLabelText('Attestation of brgya byin');
    const line = screen.getByRole('button', {
      name: 'Edit brgya byin',
    }).parentElement as HTMLElement;
    // The name, with its edit and remove buttons, is one line of the row;
    // the select is a line of its own below it.
    expect(line.textContent).toContain('brgya byin');
    expect(line.contains(picker)).toBe(false);
    expect(picker.parentElement).toBe(row('brgya byin'));
    expect(row('brgya byin').firstElementChild).toBe(line);
    expect(
      line.compareDocumentPosition(picker) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('adds an alternative, refusing one already in the group', async () => {
    await setup();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /an alternative/ }));
    });
    const input = screen.getByLabelText(/New English alternatives name/);
    fireEvent.change(input, { target: { value: 'Lord of Gods' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    });
    expect(screen.getByRole('alert').textContent).toContain('already has');
    expect(mockSave).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: 'king of gods' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    });
    expect(savedNames().at(-1)).toEqual({
      language: 'en',
      content: 'king of gods',
      contentTransformed: null,
      termType: 'translationAlternative',
      attestation: null,
    });
  });

  it('adds a Sanskrit name', async () => {
    await setup();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /a Sanskrit name/ }));
    });
    fireEvent.change(screen.getByLabelText(/New Sanskrit name/), {
      target: { value: 'Devendra' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    });
    expect(savedNames().at(-1)).toMatchObject({
      language: 'Sa-Ltn',
      content: 'Devendra',
      termType: null,
    });
  });

  it('gives attestations to the language groups only, and saves a change', async () => {
    await setup();
    expect(screen.queryByLabelText('Attestation of Indra')).toBeNull();
    expect(screen.queryByLabelText('Attestation of lord of gods')).toBeNull();
    const picker = screen.getByLabelText('Attestation of brgya byin');
    expect(picker.textContent).toBe('Attested Source');
    await act(async () => {
      fireEvent.keyDown(picker, { key: 'Enter' });
    });
    expect(
      screen.getAllByRole('option').map((option) => option.textContent),
    ).toContain('No attestation');
    await act(async () => {
      fireEvent.keyDown(
        screen.getByRole('option', { name: 'No attestation' }),
        {
          key: 'Escape',
        },
      );
    });
    await chooseAttestation('Śakra', 'Reconstructed Phonetic');
    expect(savedNames().find((n) => n.content === 'Śakra')?.attestation).toBe(
      'reconstructedPhonetic',
    );
  });

  it('clears an attestation back to none, saving it as null', async () => {
    await setup();
    await chooseAttestation('brgya byin', 'No attestation');
    expect(
      savedNames().find((n) => n.content === 'brgya byin')?.attestation,
    ).toBeNull();
  });

  it('keeps a name added over a name list changed elsewhere, offering theirs', async () => {
    const theirs = entryOf([
      MAIN,
      ALTERNATIVE,
      TIBETAN,
      SANSKRIT,
      name('added elsewhere', 'en', { termType: 'translationAlternative' }),
    ]);
    mockSave.mockResolvedValue({
      success: false,
      reason: 'stale',
      error: 'changed elsewhere',
    });
    mockRead.mockResolvedValue({ status: 'found', entry: theirs });
    const controller = await setup();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /an alternative/ }));
    });
    fireEvent.change(screen.getByLabelText(/New English alternatives name/), {
      target: { value: 'added by me' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    });

    expect(screen.getByRole('button', { name: 'Use theirs' })).toBeTruthy();
    expect(row('added by me')).toBeTruthy();
    const held = () =>
      (controller.getGlossaryEntry('e1') as GlossaryEntry).names.map(
        (n) => n.content,
      );
    expect(held()).not.toContain('added by me');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Use theirs' }));
    });
    expect(held()).toContain('added elsewhere');
    expect(held()).not.toContain('added by me');
  });

  it('marks a shared name, which can still be edited, removed and attested', async () => {
    await setup({ shared: ['n-Śakra'] });
    expect(
      row('Śakra').querySelector('[data-glossary-name-shared]'),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Edit Śakra' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remove Śakra' })).toBeTruthy();
    expect(screen.getByLabelText('Attestation of Śakra')).toBeTruthy();
    expect(
      row('Indra').querySelector('[data-glossary-name-shared]'),
    ).toBeNull();
  });

  it('still edits names when shared names could not be read, and says so', async () => {
    await setup({ shared: null });
    expect(screen.getByRole('button', { name: 'Edit Śakra' })).toBeTruthy();
    expect(screen.getByText(/could not be read/)).toBeTruthy();
  });

  it('lists another language under its code, removable only', async () => {
    await setup({ names: [MAIN, OTHER] });
    const other = group('other', 'ja');
    expect(other.textContent).toContain('ja');
    expect(other.textContent).toContain('Taishakuten');
    expect(
      screen.getByRole('button', { name: 'Remove Taishakuten' }),
    ).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: 'Edit Taishakuten' }),
    ).toBeNull();
    expect(screen.queryByLabelText('Attestation of Taishakuten')).toBeNull();
    expect(other.querySelector('button[class*="self-start"]')).toBeNull();
  });

  it('shows the root under its language for an entry with no English name', async () => {
    await setup({ names: [SANSKRIT, TIBETAN] });
    expect(group('main')).toBeNull();
    expect(row('Śakra').textContent).toContain('Root name');
    expect(screen.queryByRole('button', { name: 'Remove Śakra' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Edit Śakra' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /an alternative/ })).toBeTruthy();
    expect(screen.queryByText(/main English/i)).toBeNull();
  });

  it('edits a Tibetan name by its script, its Wylie generated again', async () => {
    await setup();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Edit brgya byin' }));
    });
    const input = screen.getByLabelText(
      'Tibetan name in script or Wylie',
    ) as HTMLInputElement;
    expect(input.value).toBe('བརྒྱ་བྱིན།');
    fireEvent.change(input, { target: { value: 'སེམས།' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });
    expect(savedNames().find((n) => n.language === 'Bo-Ltn')).toMatchObject({
      glossaryUuid: TIBETAN.glossaryUuid,
      content: 'sems',
      contentTransformed: 'སེམས།',
    });
  });

  it('refuses a Tibetan name whose Wylie a stored name has', async () => {
    await setup({
      names: [MAIN, name('sems', 'Bo-Ltn')],
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /a Tibetan name/ }));
    });
    fireEvent.change(screen.getByLabelText('Tibetan name in script or Wylie'), {
      target: { value: 'སེམས།' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    });
    expect(screen.getByRole('alert').textContent).toContain('already has');
    expect(mockSave).not.toHaveBeenCalled();
  });

  it('enters a Tibetan name as script, its Wylie shown before saving', async () => {
    await setup();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /a Tibetan name/ }));
    });
    fireEvent.change(screen.getByLabelText('Tibetan name in script or Wylie'), {
      target: { value: 'སེམས།' },
    });
    expect(
      document.querySelector('[data-glossary-name-wylie]')?.textContent,
    ).toContain('sems');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    });
    expect(savedNames().at(-1)).toMatchObject({
      language: 'Bo-Ltn',
      content: 'sems',
      contentTransformed: 'སེམས།',
    });
  });

  it('enters a Tibetan name as Wylie, its script shown and saved', async () => {
    await setup();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /a Tibetan name/ }));
    });
    fireEvent.change(screen.getByLabelText('Tibetan name in script or Wylie'), {
      target: { value: '  mtho ris  ' },
    });
    expect(
      document.querySelector('[data-glossary-name-script]')?.textContent,
    ).toContain('མཐོ་རིས།');
    expect(document.querySelector('[data-glossary-name-wylie]')).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    });
    expect(savedNames().at(-1)).toMatchObject({
      language: 'Bo-Ltn',
      content: 'mtho ris',
      contentTransformed: 'མཐོ་རིས།',
    });
  });

  it('refuses Wylie it cannot spell in script, saving nothing', async () => {
    await setup();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /a Tibetan name/ }));
    });
    fireEvent.change(screen.getByLabelText('Tibetan name in script or Wylie'), {
      target: { value: 'mtho qqq' },
    });
    expect(document.querySelector('[data-glossary-name-script]')).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    });
    expect(screen.getByRole('alert').textContent).toContain(
      'Correct the Wylie',
    );
    expect(mockSave).not.toHaveBeenCalled();
  });

  it('gives a stored Tibetan name without script its script when edited', async () => {
    await setup({ names: [MAIN, name('sems', 'Bo-Ltn')] });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Edit sems' }));
    });
    const input = screen.getByLabelText(
      'Tibetan name in script or Wylie',
    ) as HTMLInputElement;
    expect(input.value).toBe('sems');
    fireEvent.change(input, { target: { value: 'sems can' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });
    expect(savedNames().find((n) => n.language === 'Bo-Ltn')).toMatchObject({
      content: 'sems can',
      contentTransformed: 'སེམས་ཅན།',
    });
  });

  it('shows conversion warnings beside the name, and still saves it', async () => {
    const odd = toEwtsWithWarnings('ཀཨི', { finalShad: 'drop' });
    const [warning] = odd.warnings;
    expect(warning).toBeTruthy();
    await setup();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /a Tibetan name/ }));
    });
    fireEvent.change(screen.getByLabelText('Tibetan name in script or Wylie'), {
      target: { value: 'ཀཨི' },
    });
    expect(
      document.querySelector('[data-glossary-name-warnings]')?.textContent,
    ).toContain(warning);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    });
    expect(savedNames().at(-1)).toMatchObject({
      content: odd.ewts,
      contentTransformed: 'ཀཨི',
    });
    expect(
      row(odd.ewts).querySelector('[data-glossary-name-warnings]')?.textContent,
    ).toContain(warning);
  });

  it('draws script only for Tibetan names', async () => {
    await setup({
      names: [MAIN, name('Śakra', 'Sa-Ltn', { contentTransformed: 'null' })],
    });
    expect(row('Śakra').textContent).not.toContain('null');
  });

  it('shows the names without controls when read-only', async () => {
    await setup({ readOnly: true });
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(document.querySelectorAll('select')).toHaveLength(0);
    expect(row('brgya byin').textContent).toContain('Attested Source');
  });

  describe("picking the authority's names", () => {
    const reusable = (
      uuid: string,
      content: string,
      language: string,
      contentTransformed: string | null = null,
    ) => ({ uuid, content, language, contentTransformed });

    const openAdd = async (label: RegExp) => {
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: label }));
      });
    };

    const options = () =>
      [...document.querySelectorAll('[data-reusable-name]')].map(
        (option) => option.textContent,
      );

    it("lists the authority's names in the group's language that the entry lacks, narrowed by typing", async () => {
      mockReusable.mockResolvedValue([
        reusable('n-heavens', 'heavens', 'en'),
        reusable('n-heaven', 'heaven of the thirty-three', 'en'),
        reusable('n-lord', 'lord of gods', 'en'),
        // The entry's main name, in another group.
        reusable('n-Indra', 'Indra', 'en'),
      ]);
      await setup();
      await openAdd(/an alternative/);
      expect(mockReusable).toHaveBeenCalledWith(
        expect.objectContaining({ authorityUuid: 'a1', language: 'en' }),
      );
      expect(options()).toEqual(['heavens', 'heaven of the thirty-three']);
      fireEvent.change(screen.getByLabelText('New English alternatives name'), {
        target: { value: 'THIRTY' },
      });
      expect(options()).toEqual(['heaven of the thirty-three']);
      expect(screen.getByText(/as a new name/).textContent).toContain('THIRTY');
    });

    it('lists the names in a dropdown outside the form, closed by a click elsewhere', async () => {
      mockReusable.mockResolvedValue([reusable('n-a', 'Kauśika', 'en')]);
      await setup();
      await openAdd(/an alternative/);
      const input = screen.getByLabelText('New English alternatives name');
      const form = document.querySelector('[data-glossary-name-form]');
      const list = screen.getByRole('listbox');
      expect(form?.contains(list)).toBe(false);
      expect(input.getAttribute('aria-expanded')).toBe('true');

      await act(async () => {
        fireEvent.pointerDown(document.body);
      });
      expect(screen.queryByRole('listbox')).toBeNull();
      expect(input.getAttribute('aria-expanded')).toBe('false');

      fireEvent.keyDown(input, { key: 'ArrowDown' });
      expect(screen.getByRole('option').getAttribute('aria-selected')).toBe(
        'false',
      );
      await act(async () => {
        fireEvent.pointerDown(document.body);
      });
      fireEvent.change(input, { target: { value: 'kau' } });
      expect(options()).toEqual(['Kauśika']);
      fireEvent.keyDown(input, { key: 'ArrowDown' });
      expect(screen.getByRole('option').getAttribute('aria-selected')).toBe(
        'true',
      );
    });

    it('tells apart names that differ only by soft hyphens, and finds them without', async () => {
      mockReusable.mockResolvedValue([
        reusable('n-a', 'kumāra\u00ADbhūta', 'en'),
        reusable('n-b', 'kumārabhūta', 'en'),
      ]);
      await setup();
      await openAdd(/an alternative/);
      fireEvent.change(screen.getByLabelText('New English alternatives name'), {
        target: { value: 'kumarabhuta' },
      });
      expect(options()).toEqual(['kumāra-bhūta', 'kumārabhūta']);
    });

    it('narrows Wylie typed with a straight apostrophe, and picks with the keyboard', async () => {
      mockReusable.mockResolvedValue([
        reusable('n-kun', 'kun dga’', 'Bo-Ltn', 'ཀུན་དགའ།'),
      ]);
      await setup();
      await openAdd(/a Tibetan name/);
      const input = screen.getByLabelText('Tibetan name in script or Wylie');
      fireEvent.change(input, { target: { value: "kun dga'" } });
      expect(options()).toEqual(['ཀུན་དགའ།kun dga’']);
      expect(input.getAttribute('role')).toBe('combobox');
      fireEvent.keyDown(input, { key: 'ArrowDown' });
      expect(screen.getByRole('option').getAttribute('aria-selected')).toBe(
        'true',
      );
      await act(async () => {
        fireEvent.keyDown(input, { key: 'Enter' });
      });
      expect(savedNames().at(-1)).toMatchObject({
        nameUuid: 'n-kun',
        content: 'kun dga’',
      });
    });

    it('links a picked name as stored, with no new row', async () => {
      mockReusable.mockResolvedValue([
        reusable('n-mtho', 'mtho ris', 'Bo-Ltn', 'མཐོ་རིས།'),
      ]);
      await setup();
      await openAdd(/a Tibetan name/);
      fireEvent.change(
        screen.getByLabelText('Tibetan name in script or Wylie'),
        {
          target: { value: 'mtho' },
        },
      );
      await act(async () => {
        fireEvent.click(
          document.querySelector('[data-reusable-name="n-mtho"]') as Element,
        );
      });
      expect(savedNames().at(-1)).toEqual({
        language: 'Bo-Ltn',
        content: 'mtho ris',
        contentTransformed: 'མཐོ་རིས།',
        nameUuid: 'n-mtho',
        termType: null,
        attestation: null,
      });
    });

    it('adds typed text as a new name, and offers that only when it is no existing name', async () => {
      mockReusable.mockResolvedValue([
        reusable('n-svarga', 'svarga', 'Sa-Ltn'),
      ]);
      await setup();
      await openAdd(/a Sanskrit name/);
      const input = screen.getByLabelText('New Sanskrit name');
      fireEvent.change(input, { target: { value: 'svarga' } });
      expect(document.querySelector('[data-glossary-name-add-new]')).toBeNull();
      fireEvent.change(input, { target: { value: 'svargaloka' } });
      await act(async () => {
        fireEvent.click(
          document.querySelector('[data-glossary-name-add-new]') as Element,
        );
      });
      const added = savedNames().at(-1);
      expect(added).toMatchObject({
        language: 'Sa-Ltn',
        content: 'svargaloka',
      });
      expect(added).not.toHaveProperty('nameUuid');
    });

    it('offers nothing when editing a name, and says so when the names cannot be read', async () => {
      await setup();
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Edit Śakra' }));
      });
      expect(mockReusable).not.toHaveBeenCalled();
      expect(document.querySelector('[data-glossary-name-options]')).toBeNull();
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      });
      mockReusable.mockResolvedValue(null);
      await openAdd(/an alternative/);
      expect(
        document.querySelector('[data-glossary-name-options-error]')
          ?.textContent,
      ).toContain('could not be read');
    });
  });
});

describe('GlossaryEntryNames reconstructed Sanskrit', () => {
  const names = [
    MAIN,
    name('abala', 'Sa-Ltn', { attestation: 'reconstructedPhonetic' }),
  ];

  it('marks the name when it cannot be edited, keeping the label', async () => {
    await setup({ names, readOnly: true });

    expect(row('abala').textContent).toContain('*abala');
    expect(row('abala').textContent).toContain('Reconstructed');
  });

  it('shows an editor the stored text', async () => {
    await setup({ names });

    expect(row('abala').textContent).not.toContain('*');
  });
});
