import { act, fireEvent, render, screen } from '@testing-library/react';
import type {
  GlossaryEntry,
  GlossaryEntryName,
} from '@eightyfourthousand/data-access';

import {
  GlossaryRowConflict,
  GlossaryRowNames,
  englishNameOf,
  glossaryRowChrome,
} from './glossary-row';
import type { StackController } from './StackController';
import { GlossaryConflicts } from './glossary-save';
import type { GlossaryWork } from './glossary-work';

// See PassageStackController.spec.ts — the stack's barrels reach
// `data-access/ssr`, which leaks these.
jest.mock('next/server', () => ({
  NextRequest: class {},
  NextResponse: class {},
}));
jest.mock('resend', () => ({ Resend: class {} }));

const name = (
  nameUuid: string,
  language: string | null,
  content: string,
  extra: Partial<GlossaryEntryName> = {},
): GlossaryEntryName => ({
  glossaryUuid: `g-${nameUuid}`,
  nameUuid,
  nameAuthorityUuid: `a-${nameUuid}`,
  language,
  content,
  contentTransformed: null,
  termType: 'translationMain',
  attestation: null,
  ...extra,
});

const ENTRY: GlossaryEntry = {
  uuid: 'e1',
  workUuid: 'w1',
  authorityUuid: 'a1',
  definition: '<p>A god.</p>',
  definitionRend: null,
  glossMode: 'match',
  names: [
    name('n1', 'en', 'Indra'),
    name('n2', 'Bo-Ltn', 'brgya byin', { contentTransformed: 'བརྒྱ་བྱིན།' }),
    name('n3', 'Sa-Ltn', 'indra'),
    name('n4', 'en', 'Śakra', { termType: 'translationAlternative' }),
    name('n5', null, 'unlabelled'),
  ],
};

describe('englishNameOf', () => {
  it('is the main English name, not an alternative listed first', () => {
    const names = [ENTRY.names[3], ...ENTRY.names.slice(0, 3)];
    expect(englishNameOf({ ...ENTRY, names })?.content).toBe('Indra');
  });

  it('falls back to any English name, then to none', () => {
    expect(englishNameOf({ ...ENTRY, names: [ENTRY.names[3]] })?.content).toBe(
      'Śakra',
    );
    expect(
      englishNameOf({ ...ENTRY, names: [ENTRY.names[2]] }),
    ).toBeUndefined();
  });
});

describe('GlossaryRowNames', () => {
  it('shows the English name and the others with their languages', () => {
    render(<GlossaryRowNames entry={ENTRY} />);
    expect(screen.getByText('Indra').className).toContain('font-bold');
    expect(screen.getByText('Tibetan')).toBeTruthy();
    expect(screen.getByText('བརྒྱ་བྱིན།')).toBeTruthy();
    expect(screen.getByText('brgya byin')).toBeTruthy();
    expect(screen.getByText('Sanskrit')).toBeTruthy();
    expect(screen.getByText('indra')).toBeTruthy();
    expect(screen.getByText('Alternative')).toBeTruthy();
    expect(screen.getByText('Śakra')).toBeTruthy();
    expect(screen.getByText('Unknown language')).toBeTruthy();
  });

  it('labels each name with its language alone, not its script', () => {
    const names = [
      name('n1', 'en', 'Indra'),
      name('n6', 'zh', '帝釋'),
      name('n7', 'Zh-Ltn', 'dìshì'),
      name('n8', 'ja', 'たいしゃく'),
      name('n9', 'Mt-Ltn', 'qurmusta'),
      name('n10', 'Pi-Ltn', 'sakka'),
    ];
    render(<GlossaryRowNames entry={{ ...ENTRY, names }} />);
    const labels = [...document.querySelectorAll('li > span:first-child')].map(
      (label) => label.textContent,
    );
    expect(labels).toEqual([
      'Chinese',
      'Chinese',
      'Japanese',
      'Mongolian',
      'Pali',
    ]);
  });

  it('puts an asterisk on a reconstructed Sanskrit name only', () => {
    const names = [
      name('n1', 'en', 'Indra', { attestation: 'reconstructedSemantic' }),
      name('n2', 'Sa-Ltn', 'abala', { attestation: 'reconstructedPhonetic' }),
      name('n3', 'Sa-Ltn', '*bala', { attestation: 'reconstructedSemantic' }),
      name('n4', 'Sa-Ltn', 'balā', { attestation: 'attestedSource' }),
      name('n5', 'Bo-Ltn', 'stobs', { attestation: 'reconstructedPhonetic' }),
    ];
    render(<GlossaryRowNames entry={{ ...ENTRY, names }} />);

    for (const text of ['Indra', '*abala', '*bala', 'balā', 'stobs']) {
      expect(screen.getByText(text)).toBeTruthy();
    }
  });

  it('draws nothing an editor could type into', () => {
    const { container } = render(<GlossaryRowNames entry={ENTRY} />);
    expect(
      container.querySelector('input, textarea, [contenteditable="true"]'),
    ).toBeNull();
  });
});

describe('glossaryRowChrome', () => {
  const controller = (
    rows: string,
    entry: GlossaryEntry | null,
    standard: string | null | undefined = undefined,
  ) =>
    ({
      getRows: () => rows,
      getGlossary: () => ({ conflicts: new GlossaryConflicts() }),
      getGlossaryEntry: () => entry,
      getGlossaryStandard: () => standard,
    }) as unknown as StackController;

  /** The row's chrome drawn, with where the standard definition landed. */
  const drawn = (
    rend: string | null,
    standard: string | null | undefined,
    definition = ENTRY.definition,
  ) => {
    const chrome = glossaryRowChrome(
      controller(
        'glossary',
        { ...ENTRY, definition, definitionRend: rend },
        standard,
      ),
      'e1',
    );
    const header = render(<div>{chrome.header}</div>).container;
    const footer = render(<div>{chrome.footer}</div>).container;
    const standardIn = (container: HTMLElement) =>
      container.querySelector('[data-glossary-row-standard]');
    const labels = (container: HTMLElement) =>
      [
        ...container.querySelectorAll<HTMLElement>(
          '[data-definition-source-label]',
        ),
      ].map((label) => label.textContent);
    return {
      labels: { above: labels(header), below: labels(footer) },
      hidden: chrome.contentHidden,
      inHeader: standardIn(header),
      inFooter: standardIn(footer),
    };
  };

  it('draws names above a glossary row', () => {
    const chrome = glossaryRowChrome(controller('glossary', ENTRY), 'e1');
    expect(chrome.header).toBeDefined();
  });

  it('shows the standard alone, read-only, and hides the own text, for overrideWithStandard', () => {
    const row = drawn('overrideWithStandard', '<p>A kind of being.</p>');
    expect(row.hidden).toBe(true);
    expect(row.inHeader?.textContent).toContain('From the 84000 Glossary');
    expect(row.inHeader?.textContent).toContain('A kind of being.');
    expect(row.inFooter).toBeNull();
  });

  it('keeps the own text and puts the standard after it for append, before it for prepend', () => {
    const append = drawn('appendWithStandard', '<p>Standard.</p>');
    expect(append.hidden).toBe(false);
    expect(append.inHeader).toBeNull();
    expect(append.inFooter?.textContent).toContain('Standard.');
    const prepend = drawn('prependWithStandard', '<p>Standard.</p>');
    expect(prepend.hidden).toBe(false);
    expect(prepend.inHeader?.textContent).toContain('Standard.');
    expect(prepend.inFooter).toBeNull();
  });

  it('labels the parts as the reader does', () => {
    const standard = 'From the 84000 Glossary';
    const work = 'In this text';
    const labels = (rend: string, definition: string | null = '<p>S.</p>') =>
      drawn(rend, definition).labels;
    expect(labels('overrideWithStandard')).toEqual({
      above: [standard],
      below: [],
    });
    expect(labels('prependWithStandard')).toEqual({
      above: [standard, work],
      below: [],
    });
    expect(labels('appendWithStandard')).toEqual({
      above: [],
      below: [standard],
    });
    for (const blank of [null, '', '<p></p>']) {
      expect(labels('overrideWithStandard', blank).above).toEqual([]);
      expect(labels('prependWithStandard', blank).above).toEqual([]);
    }
  });

  it('does not label an own text that has no words', () => {
    for (const blank of ['', '<p></p>']) {
      const row = drawn('prependWithStandard', '<p>S.</p>', blank);
      expect(row.hidden).toBe(false);
      expect(row.labels.above).toEqual(['From the 84000 Glossary']);
    }
  });

  it('draws no standard for an own definition, nor once the own text quotes it', () => {
    for (const rend of ['incompatibleWithStandard', null]) {
      const row = drawn(rend, '<p>Standard.</p>');
      expect(row).toEqual({
        labels: { above: [], below: [] },
        hidden: false,
        inHeader: null,
        inFooter: null,
      });
    }
    const quoted = drawn('appendWithStandard', '<p>A god.</p>');
    expect(quoted.inFooter).toBeNull();
    expect(quoted.hidden).toBe(false);
  });

  it('shows the own text until the authority is read', () => {
    const row = drawn('overrideWithStandard', undefined);
    expect(row).toEqual({
      labels: { above: [], below: [] },
      hidden: false,
      inHeader: null,
      inFooter: null,
    });
  });

  it('says so when an override has no standard to show', () => {
    const row = drawn('overrideWithStandard', null);
    expect(row.hidden).toBe(true);
    expect(row.inHeader?.textContent).toContain(
      'This authority has no standard definition.',
    );
  });

  it('draws imported TEI: the asura entry shows its standard, not its own raw TEI', () => {
    const own =
      '<note type="definition"> <p>Use standard definition.</p> </note> ';
    const row = drawn(
      'overrideWithStandard',
      '<p>A type of nonhuman being.</p>',
      own,
    );
    expect(row.hidden).toBe(true);
    expect(row.inHeader?.textContent).toContain('A type of nonhuman being.');
    expect(row.inHeader?.textContent).not.toContain('Use standard definition.');
    // A standard stored as TEI draws its text too.
    const tei = drawn(
      'prependWithStandard',
      '<note type="definition"> <p>Imported standard.</p> </note>',
    );
    expect(tei.inHeader?.textContent).toContain('Imported standard.');
  });

  it('draws nothing around other rows, or an entry not read yet', () => {
    expect(glossaryRowChrome(controller('passages', ENTRY), 'e1')).toEqual({});
    expect(glossaryRowChrome(controller('glossary', null), 'e1')).toEqual({});
  });
});

describe('GlossaryRowConflict', () => {
  const glossaryWith = () => {
    const conflicts = new GlossaryConflicts();
    const entries = new Map([['e1', ENTRY]]);
    return { conflicts, entries } as unknown as GlossaryWork;
  };

  it('draws nothing until a save is refused, then the stored text', () => {
    const glossary = glossaryWith();
    const { container } = render(
      <GlossaryRowConflict glossary={glossary} uuid="e1" />,
    );
    expect(container.innerHTML).toBe('');
    act(() =>
      glossary.conflicts.set('e1', {
        theirs: { ...ENTRY, definition: '<p>Their <em>text</em>.</p>' },
      }),
    );
    expect(screen.getByRole('alert').textContent).toContain('Their text.');
    expect(screen.getByText('Use theirs')).toBeTruthy();
    expect(screen.getByText('Keep mine')).toBeTruthy();
  });

  it('keeps mine: the conflict clears and the stored entry guards the next save', () => {
    const glossary = glossaryWith();
    const theirs = { ...ENTRY, definition: '<p>Theirs.</p>' };
    glossary.conflicts.set('e1', { theirs });
    render(<GlossaryRowConflict glossary={glossary} uuid="e1" />);
    fireEvent.click(screen.getByText('Keep mine'));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(glossary.entries.get('e1')).toBe(theirs);
  });

  it('uses theirs: the conflict clears and the row shows the stored entry', () => {
    const reseed = jest.fn();
    const glossary = {
      ...glossaryWith(),
      work: { store: { peek: () => ({ reseed }) } },
    } as unknown as GlossaryWork;
    const theirs = { ...ENTRY, definition: '<p>Theirs.</p>' };
    glossary.conflicts.set('e1', { theirs });
    render(<GlossaryRowConflict glossary={glossary} uuid="e1" />);
    fireEvent.click(screen.getByText('Use theirs'));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(glossary.entries.get('e1')).toBe(theirs);
    expect(JSON.stringify(reseed.mock.calls[0][0])).toContain('Theirs.');
  });

  it('says so when the entry was deleted elsewhere', () => {
    const glossary = glossaryWith();
    glossary.conflicts.set('e1', { theirs: null });
    render(<GlossaryRowConflict glossary={glossary} uuid="e1" />);
    expect(screen.getByRole('alert').textContent).toContain('deleted');
    expect(screen.queryByText('Keep mine')).toBeNull();
    expect(screen.getByText('Discard my edit')).toBeTruthy();
  });

  it('removes a row whose entry was deleted elsewhere, when asked', () => {
    const glossary = glossaryWith();
    glossary.conflicts.set('e1', { theirs: null });
    const onRemove = jest.fn();
    render(
      <GlossaryRowConflict glossary={glossary} uuid="e1" onRemove={onRemove} />,
    );
    fireEvent.click(screen.getByText('Remove it'));
    expect(onRemove).toHaveBeenCalledWith([]);
  });
});
