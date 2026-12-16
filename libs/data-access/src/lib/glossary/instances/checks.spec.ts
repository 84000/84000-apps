import {
  isEndnote,
  isFrontBackMatter,
  isInCompound,
  isInsideAny,
  isProperNameInLowercase,
  matchTibetan,
  reviewApplies,
  sharedSpanKeys,
  tibetanFormsFor,
  tibetanSearchForms,
} from './checks';

describe('tibetanSearchForms', () => {
  it('drops a final particle from a name of three or more syllables', () => {
    expect(tibetanSearchForms('བྱང་ཆུབ་སེམས་དཔའ་བོ།')).toContain(
      'བྱང་ཆུབ་སེམས་དཔའ',
    );
  });

  it('keeps the particle of a two-syllable name', () => {
    expect(tibetanSearchForms('སངས་པ')).toEqual(['སངས་པ']);
  });

  it('adds the genitive variants', () => {
    expect(tibetanSearchForms('ཡུལ་ཡི་རྒྱལ')).toEqual([
      'ཡུལ་ཡི་རྒྱལ',
      'ཡུལའི་རྒྱལ',
    ]);
    expect(tibetanSearchForms('སེམས་ཀྱི་རང')).toContain('སེམས་རང');
  });

  it('finds nothing to look for in an empty name', () => {
    expect(tibetanSearchForms('།')).toEqual([]);
  });
});

describe('matchTibetan', () => {
  const forms = tibetanFormsFor(['སེམས།']);

  it('reports a passage with no aligned Tibetan', () => {
    expect(matchTibetan(forms, null).status).toBe('not-aligned');
  });

  it('reports an entry with no Tibetan', () => {
    expect(matchTibetan([], 'སེམས').status).toBe('no-tibetan');
  });

  it('finds the longest form', () => {
    expect(matchTibetan(['ཆོས', 'ཆོས་ཉིད'], 'དེ་ཆོས་ཉིད')).toEqual({
      status: 'found',
      start: 3,
      end: 10,
    });
    expect(matchTibetan(forms, 'རང་བཞིན').status).toBe('not-found');
  });
});

describe('text and passage checks', () => {
  it('flags a capitalized name on lowercase text', () => {
    expect(isProperNameInLowercase('Samantabhadra', 'samantabhadra')).toBe(
      true,
    );
    expect(isProperNameInLowercase('mind', 'mind')).toBe(false);
    expect(isProperNameInLowercase('Mind', 'Mind')).toBe(false);
  });

  it('flags a hyphen at either end of the span', () => {
    const text = 'a death-realm and non-self';
    expect(isInCompound(text, 2, 7)).toBe(true);
    expect(isInCompound(text, 22, 26)).toBe(true);
    expect(isInCompound(text, 0, 1)).toBe(false);
  });

  it('flags a span wholly inside another', () => {
    expect(isInsideAny([{ start: 2, end: 10 }], 2, 10)).toBe(true);
    expect(isInsideAny([{ start: 2, end: 10 }], 8, 12)).toBe(false);
    expect(isInsideAny(undefined, 0, 1)).toBe(false);
  });

  it('tells endnotes from front and back matter', () => {
    expect(isEndnote({ type: 'endnotes' })).toBe(true);
    expect(isFrontBackMatter({ type: 'endnotes' })).toBe(false);
    expect(isFrontBackMatter({ type: 'translation' })).toBe(false);
    expect(isFrontBackMatter({ type: 'summary' })).toBe(true);
  });

  it('finds spans more than one entry claims', () => {
    const at = { passageUuid: 'p', start: 0, end: 4 };
    expect([
      ...sharedSpanKeys([
        { ...at, entry: 'a' },
        { ...at, entry: 'b' },
        { ...at, start: 5, end: 9, entry: 'a' },
      ]),
    ]).toEqual(['p|0|4']);
  });

  it('holds a row only while its text is unchanged', () => {
    expect(reviewApplies({ content: 'the mind' }, 4, 8, 'mind')).toBe(true);
    expect(reviewApplies({ content: 'the Mind' }, 4, 8, 'mind')).toBe(false);
    expect(reviewApplies(undefined, 4, 8, 'mind')).toBe(false);
  });
});
