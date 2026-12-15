import { buildInstanceEdits, chunkEdits } from './edits';
import {
  findGlossaryInstances,
  type GlossaryInstanceInput,
  type GlossaryInstanceTerm,
} from './find';

const term = (
  uuid: string,
  english: string,
  more: Partial<GlossaryInstanceTerm> = {},
): GlossaryInstanceTerm => ({ uuid, anchor: `g-${uuid}`, english, ...more });

const nature = term('nat', 'nature');
const mind = term('min', 'mind');
const lord = term('lor', 'lord of death');
const death = term('dea', 'death');
// Shares its English with `mind`, so `mind` holds the form.
const mind2 = term('mi2', 'mind');

const passage = (uuid: string, content: string, label = '1.1') => ({
  uuid,
  anchor: `p-${uuid}`,
  label,
  type: 'translation',
  content,
});

const input: GlossaryInstanceInput = {
  terms: [nature, mind, lord, death, mind2],
  passages: [
    passage('1', 'The nature of mind is clear.'),
    passage('2', 'The lord of death came, and minds and nature stayed.'),
    passage('3', 'A title line naming mind.', ''),
  ],
  annotations: [
    {
      passage: '1',
      type: 'glossary-instance',
      start: 4,
      end: 10,
      glossary: 'nat',
    },
  ],
};

const find = (only?: string[]) =>
  findGlossaryInstances(input, { many: 150, ...(only ? { only } : {}) });

const sorted = (c: { id: string; term: string }[]) =>
  c.map((x) => `${x.id} ${x.term}`).sort();

describe('findGlossaryInstances', () => {
  it('proposes unlinked uses, longest first, and skips the title line', () => {
    const { candidates, summary } = find();
    expect(candidates.map((c) => [c.id, c.term, c.text])).toEqual([
      ['p-1:14', 'g-min', 'mind'],
      ['p-2:4', 'g-lor', 'lord of death'],
      ['p-2:28', 'g-min', 'minds'],
      ['p-2:38', 'g-nat', 'nature'],
    ]);
    expect(candidates[0].alsoMatches).toEqual(['g-mi2']);
    expect(candidates[0].flags).toEqual(['ambiguous']);
    expect(summary.skipped).toMatchObject({ annotated: 1, shorter: 1 });
    expect(summary.skipped.title).toBe(2);
    expect(summary.byTerm.find((s) => s.term === 'g-nat')?.existing).toBe(1);
  });

  it('reports only the entries named, as a one-entry run does', () => {
    const { candidates, summary } = find(['lor']);
    expect(sorted(candidates)).toEqual(['p-2:4 g-lor']);
    expect(summary.onlyTerm).toBe('g-lor');
    expect(summary.terms).toBe(1);
  });

  it('gives a shared form held outside the run to the entry in it', () => {
    const { candidates } = find(['mi2']);
    expect(sorted(candidates)).toEqual(['p-1:14 g-mi2', 'p-2:28 g-mi2']);
    expect(candidates[0].alsoMatches).toEqual(['g-min']);
  });

  it('returns the union of one-entry runs for a set of entries', () => {
    const both = find(['nat', 'lor']);
    expect(sorted(both.candidates)).toEqual(
      sorted([...find(['nat']).candidates, ...find(['lor']).candidates]),
    );
    expect(both.summary.onlyTerms).toEqual(['g-nat', 'g-lor']);
  });

  it('gives a span two named entries share one candidate, at the union of their spans', () => {
    const ids = (only: string[]) =>
      new Set(find(only).candidates.map((c) => c.id));
    const both = find(['min', 'mi2']);
    expect(new Set(both.candidates.map((c) => c.id))).toEqual(
      new Set([...ids(['min']), ...ids(['mi2'])]),
    );
    expect(both.candidates).toHaveLength(2);
    expect(both.candidates.map((c) => [c.term, c.alsoMatches])).toEqual([
      ['g-min', ['g-mi2']],
      ['g-min', ['g-mi2']],
    ]);
  });

  it('gives a span held outside the run to the first named entry that matches it', () => {
    const mind3 = term('mi3', 'mind');
    const { candidates } = findGlossaryInstances(
      { ...input, terms: [...input.terms, mind3] },
      { many: 150, only: ['mi3', 'mi2'] },
    );
    expect(candidates.map((c) => [c.id, c.term, c.alsoMatches])).toEqual([
      ['p-1:14', 'g-mi2', ['g-min', 'g-mi3']],
      ['p-2:28', 'g-mi2', ['g-min', 'g-mi3']],
    ]);
  });

  it('flags a candidate inside a foreign span, and no other span', () => {
    const span = (style: string) => ({
      passage: '2',
      type: 'span',
      start: 38,
      end: 44,
      content: [{ 'text-style': style }],
    });
    const flags = (style: string) =>
      findGlossaryInstances(
        { ...input, annotations: [...input.annotations, span(style)] },
        { many: 150, only: ['nat'] },
      ).candidates.map((c) => c.flags);
    expect(flags('foreign')).toEqual([['foreign']]);
    expect(flags('emphasis')).toEqual([[]]);
  });

  it('returns what a whole-work run does when every entry is named', () => {
    expect(find(input.terms.map((t) => t.uuid)).candidates).toEqual(
      find().candidates,
    );
  });

  it('skips marked entries and rejected spans', () => {
    const { candidates, summary } = findGlossaryInstances(
      {
        ...input,
        terms: [term('nat', 'nature', { glossMode: 'marked' }), lord, death],
        rejections: [
          {
            id: 'p-2:4',
            passage: '2',
            start: 4,
            end: 17,
            text: 'lord of death',
            rejectedAt: '2026-12-15T00:00:00.000Z',
          },
        ],
      },
      { many: 150 },
    );
    expect(candidates).toEqual([]);
    expect(summary.skipped.terms).toEqual([
      { term: 'g-nat', english: 'nature', reason: 'marked' },
    ]);
    expect(summary.rejections).toEqual({
      remembered: 1,
      applied: 1,
      lapsed: 0,
    });
  });
});

describe('buildInstanceEdits', () => {
  it('builds an add-annotation edit per kept candidate', () => {
    const { candidates } = find();
    const { edits, unknown } = buildInstanceEdits(candidates, input.terms, {
      drop: ['p-2:4'],
      pick: { 'p-1:14': 'g-mi2' },
      dropTerms: ['g-nat'],
    });
    expect(unknown).toEqual([]);
    expect(edits).toEqual([
      {
        op: 'add-annotation',
        passageUuid: '1',
        kind: 'glossary-instance',
        start: 14,
        end: 18,
        text: 'mind',
        data: { glossary: 'mi2' },
      },
      {
        op: 'add-annotation',
        passageUuid: '2',
        kind: 'glossary-instance',
        start: 28,
        end: 33,
        text: 'minds',
        data: { glossary: 'min' },
      },
    ]);
  });

  it('names candidates whose entry is unknown instead of throwing', () => {
    const { candidates } = find();
    const { unknown } = buildInstanceEdits(candidates, [mind]);
    expect(unknown.map((u) => u.term)).toEqual(['g-lor', 'g-nat']);
  });
});

describe('chunkEdits', () => {
  it('keeps a passage together across a chunk boundary', () => {
    const edits = ['a', 'a', 'a', 'b', 'c'].map((passageUuid) => ({
      passageUuid,
    }));
    expect(
      chunkEdits(edits, 2).map((c) => c.map((e) => e.passageUuid)),
    ).toEqual([
      ['a', 'a', 'a'],
      ['b', 'c'],
    ]);
  });
});
