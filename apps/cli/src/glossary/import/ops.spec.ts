import type { Comparison, RowResult } from './compare';
import { RESULT_PER_CALL, RESULT_PER_OP, RESULT_PER_OP_CHAR } from '../batches';
import { buildOps, sharedAuthorityUuid } from './ops';

const WORK = 'w0000000-0000-4000-8000-000000000001';
const AUTH = 'a0000000-0000-4000-8000-00000000000a';

const created = (row: number, english = `term ${row}`): RowResult => ({
  row,
  english,
  wylie: [`w${row}`],
  status: 'new',
  reasons: [],
  warnings: [],
  create: {
    names: [{ language: 'en', content: english, termType: 'translationMain' }],
    definitionRend: 'overrideWithStandard',
  },
});

const updated = (row: number, glossMode = 'match'): RowResult => ({
  row,
  english: `term ${row}`,
  wylie: [],
  status: 'update',
  reasons: [],
  warnings: [],
  entry: {
    uuid: `e${row}`,
    anchor: `g-e${row}`,
    english: null,
    wylie: [],
    glossMode,
  },
  changes: ['definition added'],
  patch: {
    uuid: `e${row}`,
    set: { definition: '<p>x</p>' },
    expect: { authority: `a${row}`, definition: null },
  },
});

const comparisonOf = (rows: RowResult[]): Comparison => ({
  rows,
  missing: [],
  summary: {
    rows: rows.length,
    flagged: 0,
    new: 0,
    update: 0,
    unchanged: 0,
    missing: 0,
  },
});

const options = { workUuid: WORK, maxOps: 50, maxChars: 40_000 };

describe('buildOps', () => {
  it('writes an upsert per decided new row and a patch per update, in row order', () => {
    const { batches, undecided } = buildOps(
      comparisonOf([created(2), updated(3), created(4)]),
      { '2': AUTH, '4': { new: { classification: 'person' } } },
      [
        {
          id: 4,
          newAuthority: { headword: 'rāja', headwordLanguage: 'Sa-Ltn' },
        },
      ],
      options,
    );
    expect(undecided).toEqual([]);
    expect(batches).toHaveLength(1);
    expect(batches[0].rows).toEqual([2, 3, 4]);
    expect(batches[0].ops).toEqual([
      {
        op: 'upsert-glossary-entry',
        entry: { authority: AUTH, ...created(2).create },
      },
      {
        op: 'patch-glossary-entry',
        uuid: 'e3',
        set: { definition: '<p>x</p>' },
        expect: { authority: 'a3', definition: null },
      },
      {
        op: 'upsert-glossary-entry',
        entry: {
          authority: {
            new: {
              headword: 'rāja',
              headwordLanguage: 'Sa-Ltn',
              definition: null,
              classification: 'person',
            },
          },
          ...created(4).create,
        },
      },
    ]);
  });

  it('refuses a comparison whose update expects no authority, unless it is skipped', () => {
    const old = updated(2);
    delete (old.patch?.expect as { authority?: string }).authority;
    const build = (decisions: Record<string, string>) =>
      buildOps(comparisonOf([old]), decisions, [], options);
    expect(() => build({})).toThrow(/older eft.*run compare again/);
    expect(build({ '2': 'skip' }).batches).toEqual([]);
  });

  it('leaves out skipped rows and new rows without a usable decision', () => {
    const result = buildOps(
      comparisonOf([
        created(2),
        created(3),
        created(4),
        updated(5),
        created(6),
        created(7),
        created(8),
        created(9),
        created(10),
      ]),
      {
        '3': 'maybe',
        '4': {
          new: { headword: '', headwordLanguage: 'en', classification: 'term' },
        },
        '5': 'skip',
        '6': 'skip',
        '7': 'new',
        '8': 'new:unseen',
        '9': { new: { classification: 'deity' } },
        '10': {
          new: { headword: 'x', headwordLanguage: '', classification: 'term' },
        },
      },
      [],
      options,
    );
    expect(result.batches.flatMap((b) => b.rows)).toEqual([]);
    expect(result.skipped).toEqual([5, 6]);
    expect(result.undecided).toEqual([
      { row: 2, reason: 'no decision' },
      { row: 3, reason: 'decision "maybe" is not a uuid, new or skip' },
      { row: 4, reason: 'no headword for the new authority' },
      {
        row: 7,
        reason: expect.stringMatching(
          /needs a classification.*term, person, place, thing, text/,
        ),
      },
      {
        row: 8,
        reason:
          'no earlier row creates label "unseen": give its first row { "new": { "classification": … }, "share": "unseen" }',
      },
      {
        row: 9,
        reason:
          'classification "deity" is not one of term, person, place, thing, text',
      },
      { row: 10, reason: 'no headword language for the new authority' },
    ]);
  });

  it('gives "new" without candidates the headword candidates would: Sanskrit, else Wylie, else English', () => {
    const row = (
      n: number,
      names: { language: string; content: string }[],
    ) => ({
      ...created(n),
      create: { names, definitionRend: 'overrideWithStandard' },
    });
    const { batches } = buildOps(
      comparisonOf([
        row(2, [
          { language: 'en', content: 'mind' },
          { language: 'Bo-Ltn', content: 'sems' },
          { language: 'Sa-Ltn', content: 'Citta' },
        ]),
        row(3, [
          { language: 'en', content: 'thought' },
          { language: 'Bo-Ltn', content: 'bsam pa' },
        ]),
        row(4, [{ language: 'en', content: 'field' }]),
      ]),
      {
        '2': { new: { classification: 'term' } },
        '3': { new: { classification: 'term' } },
        '4': { new: { classification: 'term' } },
      },
      [],
      options,
    );
    expect(
      (batches[0].ops as { entry: { authority: { new: unknown } } }[]).map(
        (o) => o.entry.authority.new,
      ),
    ).toEqual([
      {
        headword: 'citta',
        headwordLanguage: 'Sa-Ltn',
        definition: null,
        classification: 'term',
      },
      {
        headword: 'bsam pa',
        headwordLanguage: 'Bo-Ltn',
        definition: null,
        classification: 'term',
      },
      {
        headword: 'field',
        headwordLanguage: 'en',
        definition: null,
        classification: 'term',
      },
    ]);
  });

  it('leaves out a new row whose authority and English would write the same entry as an earlier row', () => {
    const result = buildOps(
      comparisonOf([
        created(2, 'mind'),
        created(3, 'Mind'),
        created(4, 'mind'),
      ]),
      { '2': AUTH, '3': AUTH, '4': { new: { classification: 'term' } } },
      [],
      options,
    );
    expect(result.batches.flatMap((b) => b.rows)).toEqual([2, 4]);
    expect(result.undecided).toEqual([
      {
        row: 3,
        reason:
          'row 2 gives the same English for the same authority, and both would write one entry',
      },
    ]);
  });

  it('leaves out a second new row whose new authority has the same headword and English', () => {
    const result = buildOps(
      comparisonOf([created(2, 'Blessed One'), created(3, 'Blessed One')]),
      {
        '2': {
          new: {
            headword: 'bhagavat',
            headwordLanguage: 'Sa-Ltn',
            classification: 'person',
          },
        },
        '3': {
          new: {
            headword: 'bhagavat',
            headwordLanguage: 'Sa-Ltn',
            classification: 'person',
          },
        },
      },
      [],
      options,
    );
    expect(result.batches.flatMap((b) => b.rows)).toEqual([2]);
    expect(result.undecided.map((u) => u.row)).toEqual([3]);
  });

  it('lists a batch whose one op is estimated past the size limit', () => {
    const result = buildOps(
      comparisonOf([created(2), created(3, 'x'.repeat(2000))]),
      { '2': AUTH, '3': AUTH },
      [],
      { ...options, maxChars: 6000 },
    );
    expect(result.batches.map((b) => b.rows)).toEqual([[2], [3]]);
    expect(result.oversized).toEqual([2]);
  });

  it('shares one new authority between rows with the same label, created by the first', () => {
    const { batches } = buildOps(
      comparisonOf([created(2), created(3)]),
      {
        '2': {
          new: {
            headword: 'ānanda',
            headwordLanguage: 'Sa-Ltn',
            classification: 'person',
          },
          share: 'a',
        },
        '3': 'new:a',
      },
      [{ id: 3, newAuthority: { headword: 'other', headwordLanguage: 'en' } }],
      options,
    );
    const uuid = sharedAuthorityUuid(WORK, 'a', 'ānanda', 'Sa-Ltn');
    expect(uuid).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    const [first, second] = batches[0].ops as {
      entry: { authority: unknown };
    }[];
    expect(first.entry.authority).toEqual({
      new: {
        headword: 'ānanda',
        headwordLanguage: 'Sa-Ltn',
        definition: null,
        classification: 'person',
        uuid,
      },
    });
    expect(second.entry.authority).toBe(uuid);
    expect(sharedAuthorityUuid(WORK, 'a', 'ānanda', 'Sa-Ltn')).toBe(uuid);
    expect(sharedAuthorityUuid(WORK, 'b', 'ānanda', 'Sa-Ltn')).not.toBe(uuid);
    // a label reused later for another term is another authority
    expect(sharedAuthorityUuid(WORK, 'a', 'kleśa', 'Sa-Ltn')).not.toBe(uuid);
  });

  it('joins a label with the same classification and leaves out one that gives another', () => {
    const decide = (classification: string) => ({
      new: { classification },
      share: 'a',
    });
    const { batches, undecided } = buildOps(
      comparisonOf([created(2), created(3), created(4)]),
      { '2': decide('person'), '3': decide('person'), '4': decide('place') },
      [],
      options,
    );
    const ops = batches[0].ops as { entry: { authority: unknown } }[];
    expect(ops).toHaveLength(2);
    expect(ops[1].entry.authority).toBe(
      (ops[0].entry.authority as { new: { uuid: string } }).new.uuid,
    );
    expect(undecided).toEqual([
      { row: 4, reason: 'label "a" is classified person by row 2' },
    ]);
  });

  it('splits 1,000 rows into batches whose estimated dry run stays under the limit', () => {
    const rows = Array.from({ length: 1000 }, (_, i) =>
      created(i + 2, `term ${i} ${'x'.repeat(i % 300)}`),
    );
    const decisions = Object.fromEntries(
      rows.map((r) => [String(r.row), AUTH]),
    );
    const { batches } = buildOps(comparisonOf(rows), decisions, [], options);
    expect(batches.flatMap((b) => b.rows)).toEqual(rows.map((r) => r.row));
    for (const b of batches) {
      expect(b.ops.length).toBeLessThanOrEqual(50);
      const estimate =
        RESULT_PER_CALL +
        b.ops.reduce<number>(
          (n, op) =>
            n + RESULT_PER_OP + JSON.stringify(op).length * RESULT_PER_OP_CHAR,
          0,
        );
      expect(b.estimate).toBe(estimate);
      expect(b.estimate).toBeLessThanOrEqual(40_000);
    }
  });

  it('closes a batch at the op limit', () => {
    const rows = Array.from({ length: 7 }, (_, i) => updated(i + 2));
    const { batches } = buildOps(comparisonOf(rows), {}, [], {
      ...options,
      maxOps: 3,
    });
    expect(batches.map((b) => b.rows.length)).toEqual([3, 3, 1]);
  });

  it('lists the marked entries it writes or matches', () => {
    const unchanged: RowResult = {
      ...updated(4, 'marked'),
      status: 'unchanged',
    };
    delete unchanged.patch;
    const { marked } = buildOps(
      comparisonOf([
        updated(2, 'marked'),
        updated(3),
        unchanged,
        updated(5, 'marked'),
      ]),
      { '5': 'skip' },
      [],
      options,
    );
    expect(marked.map((m) => m.uuid)).toEqual(['e2', 'e4']);
  });
});
