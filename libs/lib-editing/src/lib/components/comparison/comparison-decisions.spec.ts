import {
  decisionEntry,
  formatComparisonDecisions,
} from './comparison-decisions';
import type { ComparisonItem, ComparisonSet } from './comparison-set';

const item: ComparisonItem = {
  id: 'i1',
  cells: {
    bo: { folio: { toh: 'toh1', folio: 1, side: 'a' } },
    en: { text: 'English' },
    alt: {
      options: [
        { id: 'a', text: 'Option A' },
        { id: 'b', text: 'Option B' },
      ],
    },
  },
};

describe('decisionEntry', () => {
  it('is undefined when nothing was decided', () => {
    expect(decisionEntry(item, ['en', 'alt'], {})).toBeUndefined();
    expect(
      decisionEntry(item, ['en', 'alt'], {
        comment: '  ',
        textEdits: { en: 'English' },
        optionEdits: { a: 'Option A' },
      }),
    ).toBeUndefined();
  });

  it('lists the action, option, edits and trimmed comment', () => {
    expect(
      decisionEntry(item, ['en', 'alt'], {
        action: 'keep',
        option: 'b',
        textEdits: { en: 'English, edited' },
        optionEdits: { a: 'A edited', b: 'B edited' },
        comment: '  Check this. ',
      }),
    ).toEqual({
      id: 'i1',
      action: 'keep',
      option: 'b',
      edits: { en: 'English, edited', alt: 'B edited' },
      comment: 'Check this.',
    });
  });

  it('reports "None of these" and drops the edit of an option not chosen', () => {
    expect(
      decisionEntry(item, ['alt'], { none: true, optionEdits: { a: 'x' } }),
    ).toEqual({ id: 'i1', none: true });
  });

  it('ignores edits in a column that is not editable', () => {
    expect(
      decisionEntry(item, [], { textEdits: { en: 'changed' } }),
    ).toBeUndefined();
  });
});

describe('formatComparisonDecisions', () => {
  const set: ComparisonSet = {
    title: 'Batch 1',
    columns: [{ id: 'en', label: 'English' }],
    editable: ['en'],
    items: [
      { id: 'i1', cells: { en: { text: 'One' } } },
      { id: 'i2', cells: { en: { text: 'Two' } }, suggestion: { reason: 'x' } },
      { id: 'i3', cells: { en: { text: 'Three' } } },
    ],
  };

  it('heads the message, lists decided items in set order and counts the rest', () => {
    const message = formatComparisonDecisions(set, {
      i3: { comment: 'Later' },
      i1: { textEdits: { en: 'One, edited' } },
    });
    const [header, json] = message.split('\n```json\n');
    expect(header).toBe(
      'Comparison decisions for "Batch 1": 2 of 3 items decided, 1 undecided.',
    );
    expect(JSON.parse(json.replace(/\n```$/, ''))).toEqual({
      decisions: [
        { id: 'i1', edits: { en: 'One, edited' } },
        { id: 'i3', comment: 'Later' },
      ],
      undecided: 1,
    });
    expect(message).not.toMatch(/"Two"|"Three"|"One"/);
  });
});
