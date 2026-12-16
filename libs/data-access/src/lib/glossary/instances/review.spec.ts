import { findGlossaryInstances } from './find';
import {
  buildGlossaryInstanceReview,
  type GlossaryInstanceReviewInput,
  type GlossaryInstanceReviewTerm,
} from './review';
import {
  glossaryInstanceViewCounts,
  glossaryInstanceViewItems,
  GLOSSARY_INSTANCE_REVIEW_VIEWS,
} from './review-views';

const term = (
  uuid: string,
  english: string,
  more: Partial<GlossaryInstanceReviewTerm> = {},
): GlossaryInstanceReviewTerm => ({
  uuid,
  anchor: `g-${uuid}`,
  english,
  tibetan: [],
  ...more,
});

const passage = (
  uuid: string,
  content: string,
  label = '1.1',
  type = 'translation',
) => ({
  uuid,
  anchor: `p-${uuid}`,
  label,
  type,
  content,
});

const sems = [{ wylie: 'sems', script: 'སེམས།' }];
const mind = term('min', 'mind', { tibetan: sems });
const Mind = term('Min', 'Mind');
const nature = term('nat', 'nature', { alternatives: 'natures, the nature' });
const sam = term('sam', 'Samantabhadra');
const karma = term('kar', 'karma', { glossMode: 'marked' });
const unused = term('ele', 'elephant');

const input: GlossaryInstanceReviewInput = {
  work: { uuid: 'w', toh: 'toh1' },
  terms: [mind, Mind, nature, sam, karma, unused],
  passages: [
    passage('1', 'The nature of mind is clear.'),
    passage('2', 'Then samantabhadra spoke of mind-nature and karma.', '1.2'),
    passage('3', 'A note on the mind.', 'n.1', 'endnotes'),
    passage('4', 'A summary of mind.', 's.1', 'summary'),
    passage('5', 'Chapter mind', '', 'chapterHeader'),
    passage('6', 'The foreign mind.', '1.3'),
  ],
  instances: [
    { uuid: 'ann-1', passage: '1', start: 4, end: 10, glossary: 'nat' },
  ],
  annotations: [
    {
      passage: '6',
      type: 'span',
      start: 4,
      end: 16,
      content: [{ 'text-style': 'foreign' }],
    },
  ],
  tibetan: new Map([
    ['1', 'སེམས་ཀྱི་རང་བཞིན།'],
    ['2', 'ཀུན་ཏུ་བཟང་པོ།'],
  ]),
};

const review = buildGlossaryInstanceReview(input);
const row = (id: string) => review.rows.find((r) => r.id === id);

describe('buildGlossaryInstanceReview', () => {
  it('lists existing instances and new matches, one row per entry on a shared span', () => {
    expect(review.rows.map((r) => [r.id, r.annotation])).toEqual([
      ['1:4:10:nat', 'ann-1'],
      ['1:14:18:min', null],
      ['1:14:18:Min', null],
      ['2:5:18:sam', null],
      ['2:28:32:min', null],
      ['2:28:32:Min', null],
      ['2:33:39:nat', null],
      ['3:14:18:min', null],
      ['3:14:18:Min', null],
      ['4:13:17:min', null],
      ['4:13:17:Min', null],
      ['6:12:16:min', null],
      ['6:12:16:Min', null],
    ]);
    expect(row('1:14:18:min')).toMatchObject({
      passage: '1',
      label: '1.1',
      type: 'translation',
      start: 14,
      end: 18,
      text: 'mind',
      entry: 'min',
      context: 'The nature of mind is clear.',
    });
  });

  it('flags each check a row fails', () => {
    expect(row('1:14:18:min')?.flags).toEqual(['shared-span']);
    expect(row('1:14:18:Min')?.flags).toEqual([
      'shared-span',
      'proper-lowercase',
    ]);
    expect(row('2:28:32:min')?.flags).toEqual([
      'tibetan-not-found',
      'shared-span',
      'compound',
    ]);
    expect(row('2:5:18:sam')?.flags).toEqual(['proper-lowercase']);
    expect(row('3:14:18:min')?.flags).toEqual([
      'not-aligned',
      'shared-span',
      'endnote',
    ]);
    expect(row('4:13:17:min')?.flags).toEqual([
      'not-aligned',
      'shared-span',
      'front-back',
    ]);
    expect(row('6:12:16:min')?.flags).toEqual([
      'not-aligned',
      'shared-span',
      'foreign',
    ]);
    // An entry with no Tibetan name gets no Tibetan flag.
    expect(row('2:33:39:nat')?.flags).toEqual(['compound']);
  });

  it('lists every entry, with its names and mode, undecided', () => {
    expect(review.entries[0]).toEqual({
      uuid: 'min',
      english: 'mind',
      alternatives: [],
      tibetan: sems,
      mode: 'match',
      status: null,
    });
    expect(review.entries[2].alternatives).toEqual(['natures', 'the nature']);
    expect(review.entries[4].mode).toBe('marked');
    expect(review).toMatchObject({
      formatVersion: 1,
      work: { uuid: 'w', toh: 'toh1' },
      revision: 0,
    });
    expect(review.rows.some((r) => r.suggestion || r.decision)).toBe(false);
  });

  it('adds a row for an entry matching the exact span of another entry’s instance', () => {
    const linked = buildGlossaryInstanceReview({
      ...input,
      instances: [
        ...input.instances,
        { uuid: 'ann-2', passage: '1', start: 14, end: 18, glossary: 'min' },
      ],
    });
    expect(
      linked.rows
        .filter((r) => r.passage === '1')
        .map((r) => [r.id, r.annotation, r.flags.includes('shared-span')]),
    ).toEqual([
      ['1:4:10:nat', 'ann-1', false],
      ['1:14:18:min', 'ann-2', true],
      ['1:14:18:Min', null, true],
    ]);
  });

  it('keeps an instance in a passage the snapshot lacks', () => {
    const lost = buildGlossaryInstanceReview({
      ...input,
      instances: [
        {
          uuid: 'ann-9',
          passage: 'p-gone',
          start: 0,
          end: 4,
          glossary: 'min',
          text: 'mind',
          label: '9.9',
        },
      ],
    });
    expect(lost.rows.find((r) => r.annotation === 'ann-9')).toMatchObject({
      id: 'p-gone:0:4:min',
      text: 'mind',
      label: '9.9',
      type: null,
    });
  });
});

describe('findGlossaryInstances with eachEntry', () => {
  it('leaves the default output as it was', () => {
    const { candidates } = findGlossaryInstances(input, { many: 150 });
    expect(
      candidates.filter((c) => c.passage === '1' && c.term !== 'g-nat'),
    ).toEqual([
      expect.objectContaining({
        id: 'p-1:14',
        term: 'g-min',
        alsoMatches: ['g-Min'],
      }),
    ]);
  });

  it('reports each entry on a shared span', () => {
    const { candidates, summary } = findGlossaryInstances(input, {
      many: 150,
      eachEntry: true,
    });
    expect(
      candidates
        .filter((c) => c.passage === '1' && c.term !== 'g-nat')
        .map((c) => [c.term, c.alsoMatches]),
    ).toEqual([
      ['g-min', ['g-Min']],
      ['g-Min', ['g-min']],
    ]);
    expect(summary.byTerm.find((t) => t.term === 'g-Min')?.found).toBe(5);
  });

  it('adds no match beside an instance inside a cited title', () => {
    const { candidates } = findGlossaryInstances(
      {
        terms: [mind, Mind],
        passages: [passage('1', 'The nature of mind is clear.')],
        annotations: [
          {
            passage: '1',
            type: 'glossary-instance',
            start: 14,
            end: 18,
            glossary: 'min',
          },
          { passage: '1', type: 'inline-title', start: 0, end: 27 },
        ],
      },
      { many: 150, eachEntry: true },
    );
    expect(candidates).toEqual([]);
  });
});

describe('review views', () => {
  it('counts each view', () => {
    expect(glossaryInstanceViewCounts(review)).toEqual({
      'Tibetan not found': 1,
      'Shared span': 10,
      'Entries with no instances': 2,
      'Proper name in lowercase': 6,
      'In a compound': 3,
      Foreign: 2,
      Endnotes: 2,
      'Front / back matter': 2,
      'Not aligned': 3,
      'Not yet decided': 13,
    });
  });

  it('lists the entries with no rows, marked ones included', () => {
    const view = GLOSSARY_INSTANCE_REVIEW_VIEWS.find(
      (v) => v.name === 'Entries with no instances',
    );
    expect(view && glossaryInstanceViewItems(review, view)).toEqual([
      'kar',
      'ele',
    ]);
  });

  it('counts a lapsed decision as not yet decided', () => {
    const decided = {
      ...review,
      rows: review.rows.map((r, i) => ({
        ...r,
        ...(i < 2
          ? { decision: { action: 'keep' as const, lapsed: i === 1 } }
          : {}),
      })),
    };
    expect(glossaryInstanceViewCounts(decided)['Not yet decided']).toBe(12);
  });
});
