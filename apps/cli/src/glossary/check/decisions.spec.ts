import type { StoredEntry } from '../import/entry-diff';
import { decisionOps } from './decisions';

const A = 'e0000000-0000-4000-8000-000000000001';
const B = 'e0000000-0000-4000-8000-000000000002';
const C = 'e0000000-0000-4000-8000-000000000003';

const stored = [
  {
    uuid: A,
    authorityUuid: 'x',
    definition: '<p>use standard</p>',
    definitionRend: 'overrideWithStandard',
    names: [],
  },
  { uuid: B, authorityUuid: 'x', definition: null, names: [] },
  {
    uuid: C,
    authorityUuid: 'x',
    definition: '<p>Both.</p>',
    definitionRend: 'bothWithStandard',
    names: [],
  },
] as StoredEntry[];

describe('decisionOps', () => {
  it('sets only what a decision gives and expects the authority and stored values', () => {
    expect(
      decisionOps(
        [
          { uuid: A, action: 'apply', definition: '<p>Mind.</p>' },
          { uuid: B.toUpperCase(), action: 'apply', definitionRend: null },
        ],
        stored,
      ),
    ).toEqual({
      ops: [
        {
          op: 'patch-glossary-entry',
          uuid: A,
          set: { definition: '<p>Mind.</p>' },
          expect: { authority: 'x', definition: '<p>use standard</p>' },
        },
        {
          op: 'patch-glossary-entry',
          uuid: B,
          set: { definitionRend: null },
          expect: { authority: 'x', definitionRend: null },
        },
      ],
      skipped: [],
    });
  });

  it('writes no op for a skip', () => {
    expect(decisionOps([{ uuid: A, action: 'skip' }], stored)).toEqual({
      ops: [],
      skipped: [A],
    });
  });

  it('names every unusable decision at once', () => {
    const unknown = 'f0000000-0000-4000-8000-000000000009';
    expect(() =>
      decisionOps(
        [
          { uuid: unknown, action: 'skip' },
          { uuid: A, action: 'apply' },
          { uuid: B, action: 'apply', definitionRend: 'bothWithStandard' },
          { uuid: B, action: 'skip' },
          { action: 'apply' },
        ],
        stored,
      ),
    ).toThrow(
      new RegExp(
        [
          `${unknown} is not an entry`,
          `${A} is an apply with neither`,
          `${B} has definitionRend "bothWithStandard"`,
          `${B} has more than one decision`,
          'Decision 5 names no entry uuid',
        ].join('[^]*'),
      ),
    );
  });

  it('refuses to change a stored rend apply-work-edits cannot expect', () => {
    expect(() =>
      decisionOps(
        [{ uuid: C, action: 'apply', definitionRend: 'appendWithStandard' }],
        stored,
      ),
    ).toThrow(`${C} stores definitionRend "bothWithStandard"`);
    expect(
      decisionOps(
        [{ uuid: C, action: 'apply', definition: '<p>B.</p>' }],
        stored,
      ).ops,
    ).toHaveLength(1);
  });

  it('refuses to change an entry the snapshot gives no authority', () => {
    const orphan = [
      { uuid: A, definition: null, names: [] },
    ] as unknown as StoredEntry[];
    expect(() =>
      decisionOps(
        [{ uuid: A, action: 'apply', definition: '<p>Mind.</p>' }],
        orphan,
      ),
    ).toThrow(`${A} has no authority in the snapshot`);
    expect(decisionOps([{ uuid: A, action: 'skip' }], orphan).skipped).toEqual([
      A,
    ]);
  });

  it('refuses to change an entry relinked while the snapshot was taken', () => {
    const torn = [
      {
        uuid: A,
        authorityUuid: 'y',
        authority: { uuid: 'x', headword: null, definition: '' },
        definition: null,
        names: [],
      },
    ] as StoredEntry[];
    expect(() =>
      decisionOps(
        [{ uuid: A, action: 'apply', definition: '<p>Mind.</p>' }],
        torn,
      ),
    ).toThrow(`${A} was relinked while the snapshot was taken`);
  });

  it('refuses a file that is not an array', () => {
    expect(() => decisionOps({ [A]: 'skip' }, stored)).toThrow(/JSON array/);
  });
});
