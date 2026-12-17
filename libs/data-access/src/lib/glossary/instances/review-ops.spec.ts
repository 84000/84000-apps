import {
  buildGlossaryInstanceReviewOps,
  chunkGlossaryInstanceReviewOps,
} from './review-ops';
import type {
  GlossaryInstanceReview,
  GlossaryInstanceReviewRow,
} from './review-types';

const entry = (uuid: string) => ({
  uuid,
  english: uuid,
  alternatives: [],
  tibetan: [],
  mode: 'match',
  status: null,
});

const row = (
  passage: string,
  start: number,
  entryUuid: string,
  extra: Partial<GlossaryInstanceReviewRow> = {},
): GlossaryInstanceReviewRow => ({
  id: `${passage}:${start}:${start + 4}:${entryUuid}`,
  passage,
  label: '1.1',
  type: 'translation',
  start,
  end: start + 4,
  text: 'mind',
  context: '… mind …',
  entry: entryUuid,
  annotation: null,
  flags: [],
  ...extra,
});

const doc = (rows: GlossaryInstanceReviewRow[]): GlossaryInstanceReview => ({
  formatVersion: 1,
  work: { uuid: 'w', toh: 'toh1' },
  revision: 1,
  entries: [entry('e1'), entry('e2'), entry('e3')],
  rows,
});

const keep = { action: 'keep' as const, by: 'ed', at: '2026-12-16' };
const remove = { action: 'remove' as const };
const move = (to: string) => ({ action: 'move' as const, entry: to });

describe('buildGlossaryInstanceReviewOps', () => {
  it('gives nothing for suggestions and undecided rows', () => {
    const ops = buildGlossaryInstanceReviewOps(
      doc([
        row('p1', 0, 'e1', { suggestion: { action: 'keep' } }),
        row('p1', 10, 'e1', {
          annotation: 'a1',
          suggestion: { action: 'remove', reason: 'common word' },
        }),
      ]),
    );
    expect(ops).toEqual({
      edits: [],
      adds: 0,
      removes: 0,
      decided: 0,
      undecided: 2,
    });
  });

  it('carries out keep, remove and move', () => {
    const { edits } = buildGlossaryInstanceReviewOps(
      doc([
        row('p1', 0, 'e1', { decision: keep }),
        row('p1', 10, 'e1', { annotation: 'a1', decision: keep }),
        row('p1', 20, 'e1', { annotation: 'a2', decision: remove }),
        row('p1', 30, 'e1', { decision: remove }),
        row('p1', 40, 'e1', { annotation: 'a3', decision: move('e2') }),
        row('p1', 50, 'e1', { decision: move('e3') }),
      ]),
    );
    const add = (start: number, glossary: string) => ({
      op: 'add-annotation',
      passageUuid: 'p1',
      kind: 'glossary-instance',
      start,
      end: start + 4,
      text: 'mind',
      data: { glossary },
    });
    const del = (annotationUuid: string) => ({
      op: 'remove-annotation',
      passageUuid: 'p1',
      annotationUuid,
    });
    expect(edits).toEqual([
      del('a2'),
      del('a3'),
      add(0, 'e1'),
      add(40, 'e2'),
      add(50, 'e3'),
    ]);
  });

  it('decides only the kept row of a shared span', () => {
    const { edits, undecided } = buildGlossaryInstanceReviewOps(
      doc([
        row('p1', 0, 'e1', { flags: ['shared-span'], decision: keep }),
        row('p1', 0, 'e2', { flags: ['shared-span'] }),
        row('p1', 0, 'e3', { flags: ['shared-span'], annotation: 'a1' }),
      ]),
    );
    expect(edits.map((e) => e.op)).toEqual(['add-annotation']);
    expect(undecided).toBe(2);
  });

  it('ignores lapsed decisions and kept removals with no instance', () => {
    const { edits } = buildGlossaryInstanceReviewOps(
      doc([
        row('p1', 0, 'e1', { decision: { ...keep, lapsed: true } }),
        row('p1', 10, 'e1', {
          annotation: 'a1',
          decision: { ...remove, lapsed: true },
        }),
        row('p1', 20, 'e1', { annotation: null, decision: remove }),
      ]),
    );
    expect(edits).toEqual([]);
  });

  it('adds nothing where the target entry is already linked', () => {
    const { edits } = buildGlossaryInstanceReviewOps(
      doc([
        row('p1', 0, 'e1', { decision: move('e2') }),
        row('p1', 0, 'e2', { annotation: 'a1' }),
        row('p1', 10, 'e1', { decision: move('e3') }),
        row('p1', 10, 'e3', { decision: keep }),
      ]),
    );
    expect(edits).toHaveLength(1);
    expect(edits[0]).toMatchObject({ start: 10, data: { glossary: 'e3' } });
  });

  it('gives the same edits whatever the row order or extra fields', () => {
    const rows = [
      row('p2', 5, 'e1', { decision: keep }),
      row('p1', 10, 'e2', { annotation: 'a1', decision: remove }),
      row('p1', 0, 'e1', { decision: move('e3'), note: 'see 1.2' }),
    ];
    const a = buildGlossaryInstanceReviewOps(doc(rows));
    const shuffled = [rows[2], rows[0], rows[1]].map((r) => ({
      ...r,
      selected: true,
    }));
    const b = buildGlossaryInstanceReviewOps(doc(shuffled));
    expect(JSON.stringify(b.edits)).toBe(JSON.stringify(a.edits));
  });

  it('refuses a move to an entry that is not in the review', () => {
    expect(() =>
      buildGlossaryInstanceReviewOps(
        doc([row('p1', 0, 'e1', { decision: move('nope') })]),
      ),
    ).toThrow(/entry nope/);
  });

  it('batches at most 50 edits, a passage’s edits in one batch', () => {
    const passages = { p1: 30, p2: 30, p3: 15, p4: 5, p5: 60 };
    const rows = Object.entries(passages).flatMap(([p, n]) =>
      Array.from({ length: n }, (_, i) =>
        row(p, i * 10, 'e1', { decision: keep }),
      ),
    );
    const batches = chunkGlossaryInstanceReviewOps(
      buildGlossaryInstanceReviewOps(doc(rows)),
    );
    expect(batches.map((b) => b.length)).toEqual([30, 50, 60]);
    for (const b of batches)
      expect(new Set(b.map((e) => e.passageUuid)).size).toBeLessThanOrEqual(
        b.length > 50 ? 1 : 3,
      );
  });
});
