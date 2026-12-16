import type {
  GlossaryInstanceReview,
  GlossaryInstanceReviewRow,
} from './review-types';
import { glossaryInstanceReviewCounts } from './review-views';

const row = (
  id: string,
  extra: Partial<GlossaryInstanceReviewRow> = {},
): GlossaryInstanceReviewRow => ({
  id,
  passage: 'p1',
  label: '1.1',
  type: 'translation',
  start: 0,
  end: 4,
  text: 'mind',
  context: 'mind',
  entry: 'e1',
  annotation: null,
  flags: [],
  ...extra,
});

const review: GlossaryInstanceReview = {
  formatVersion: 1,
  work: { uuid: 'w', toh: 'toh1' },
  revision: 0,
  entries: [
    {
      uuid: 'e1',
      english: 'Mind',
      alternatives: [],
      tibetan: [],
      mode: 'match',
      status: null,
    },
    {
      uuid: 'e2',
      english: 'Body',
      alternatives: [],
      tibetan: [],
      mode: 'marked',
      status: null,
    },
  ],
  rows: [
    row('a', { decision: { action: 'keep' }, flags: ['shared-span'] }),
    row('b', { decision: { action: 'remove', lapsed: true } }),
    row('c', { decision: { action: 'move', entry: 'e2' } }),
    row('d', { suggestion: { action: 'remove' }, flags: ['foreign'] }),
  ],
};

describe('glossaryInstanceReviewCounts', () => {
  it('counts decisions, leaving lapsed ones undecided', () => {
    const counts = glossaryInstanceReviewCounts(review);
    expect(counts).toMatchObject({
      rows: 4,
      entries: 2,
      decided: 2,
      undecided: 2,
      decisions: { keep: 1, remove: 0, move: 1 },
      suggested: 1,
    });
    expect(counts.views).toMatchObject({
      'Shared span': 1,
      Foreign: 1,
      'Entries with no instances': 1,
      'Not yet decided': 2,
    });
    expect(Object.keys(counts.views)).toHaveLength(10);
  });
});
