import { mergeGlossaryInstanceReview } from './review-merge';
import type {
  GlossaryInstanceReview,
  GlossaryInstanceReviewRow,
} from './review-types';

const passages = [
  { uuid: 'p1', anchor: 'p-1', content: 'The mind and the Mind.' },
  { uuid: 'p2', anchor: 'p-2', content: 'Nature and mind.' },
];

const row = (
  passage: string,
  start: number,
  end: number,
  entry: string,
  text: string,
  more: Partial<GlossaryInstanceReviewRow> = {},
): GlossaryInstanceReviewRow => ({
  id: `${passage}:${start}:${end}:${entry}`,
  passage,
  label: '1.1',
  type: 'translation',
  start,
  end,
  text,
  context: '',
  entry,
  annotation: null,
  flags: [],
  ...more,
});

const doc = (
  rows: GlossaryInstanceReviewRow[],
  more: Partial<GlossaryInstanceReview> = {},
): GlossaryInstanceReview => ({
  formatVersion: 1,
  work: { uuid: 'w', toh: 'toh1' },
  revision: 0,
  entries: [
    {
      uuid: 'min',
      english: 'mind',
      alternatives: [],
      tibetan: [],
      mode: 'match',
      status: null,
    },
    {
      uuid: 'nat',
      english: 'nature',
      alternatives: [],
      tibetan: [],
      mode: 'match',
      status: null,
    },
  ],
  rows,
  ...more,
});

const keep = { action: 'keep' as const, by: 'ed', at: '2026-12-16' };
const remove = { action: 'remove' as const, by: 'ed', at: '2026-12-16' };

describe('mergeGlossaryInstanceReview', () => {
  it('carries suggestions, decisions, notes and statuses by id', () => {
    const next = doc([
      row('p1', 4, 8, 'min', 'mind'),
      row('p2', 0, 6, 'nat', 'Nature'),
    ]);
    const previous = doc(
      [
        row('p1', 4, 8, 'min', 'mind', {
          suggestion: { action: 'remove', reason: 'a sense' },
          decision: keep,
          note: 'checked',
        }),
      ],
      { revision: 4 },
    );
    previous.entries[0].status = 'done';
    const { review, carried, lapsed, kept } = mergeGlossaryInstanceReview(
      next,
      previous,
      passages,
    );
    expect(review.rows[0]).toMatchObject({
      suggestion: { action: 'remove', reason: 'a sense' },
      decision: keep,
      note: 'checked',
    });
    expect(review.rows[1].decision).toBeUndefined();
    expect(review.entries.map((e) => e.status)).toEqual(['done', null]);
    expect(review.revision).toBe(4);
    expect({ carried, lapsed, kept }).toEqual({
      carried: 1,
      lapsed: 0,
      kept: 0,
    });
  });

  it('lapses a decision whose span now holds other text', () => {
    // The span held "Mind" when it was decided; it now holds "mind".
    const next = doc([row('p1', 4, 8, 'min', 'mind')]);
    const previous = doc([row('p1', 4, 8, 'min', 'Mind', { decision: keep })]);
    const { review, lapsed } = mergeGlossaryInstanceReview(
      next,
      previous,
      passages,
    );
    expect(review.rows[0].decision).toEqual({ ...keep, lapsed: true });
    expect(lapsed).toBe(1);
  });

  it('keeps a decided row the snapshot lost, lapsed, when its text changed', () => {
    const previous = doc([
      row('p2', 0, 6, 'nat', 'nature', { decision: keep }),
    ]);
    const { review, kept } = mergeGlossaryInstanceReview(
      doc([]),
      previous,
      passages,
    );
    expect(review.rows).toEqual([
      row('p2', 0, 6, 'nat', 'nature', { decision: { ...keep, lapsed: true } }),
    ]);
    expect(kept).toBe(1);
  });

  it('keeps a removed row as removed while its text is unchanged', () => {
    const previous = doc([
      row('p2', 11, 15, 'min', 'mind', {
        annotation: 'ann-1',
        decision: remove,
      }),
    ]);
    const { review } = mergeGlossaryInstanceReview(doc([]), previous, passages);
    expect(review.rows).toEqual([
      row('p2', 11, 15, 'min', 'mind', { decision: remove }),
    ]);
  });

  it('drops a decided row whose entry is no longer in the glossary', () => {
    const previous = doc([
      row('p2', 11, 15, 'gone', 'mind', { decision: remove }),
      row('p1', 4, 8, 'gone', 'mind', { decision: keep }),
    ]);
    const { review } = mergeGlossaryInstanceReview(doc([]), previous, passages);
    expect(review.rows).toEqual([]);
  });

  it('drops an undecided or kept row the snapshot lost', () => {
    const previous = doc([
      row('p2', 11, 15, 'min', 'mind', { suggestion: { action: 'keep' } }),
      row('p1', 4, 8, 'min', 'mind', { decision: keep }),
    ]);
    const { review } = mergeGlossaryInstanceReview(doc([]), previous, passages);
    expect(review.rows).toEqual([]);
  });

  it('sorts kept rows into reading order', () => {
    const next = doc([row('p2', 11, 15, 'min', 'mind')]);
    const previous = doc([
      row('p1', 4, 8, 'min', 'mind', { decision: remove }),
    ]);
    const { review } = mergeGlossaryInstanceReview(next, previous, passages);
    expect(review.rows.map((r) => r.id)).toEqual([
      'p1:4:8:min',
      'p2:11:15:min',
    ]);
  });
});
