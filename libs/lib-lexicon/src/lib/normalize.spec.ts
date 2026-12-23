import {
  normalizeHeadword,
  normalizeSanskrit,
  normalizeTibetan,
} from './normalize';

describe('normalizeTibetan', () => {
  it.each([
    'བྱང་ཆུབ་སེམས་',
    'བྱང་ཆུབ་སེམས།',
    'byang chub sems',
    'byang chub sems/ ',
  ])('%s is byang chub sems', (text) => {
    expect(normalizeTibetan(text)).toBe('byang chub sems');
  });

  it('writes the a-chung as an ASCII apostrophe in either script', () => {
    expect(normalizeTibetan('འོད་གསལ་བ')).toBe("'od gsal ba");
    expect(normalizeTibetan('’od gsal ba')).toBe("'od gsal ba");
  });

  it('keeps capitals, which are letters of their own', () => {
    expect(normalizeTibetan('ka Ta ka')).toBe('ka Ta ka');
  });

  it('drops marks of doubt and homonym numbers', () => {
    expect(normalizeTibetan('ka?? kha2')).toBe('ka kha');
  });
});

describe('normalizeSanskrit', () => {
  it('is lower case and composed, with no hyphens or digits', () => {
    expect(normalizeSanskrit('S\u0301u\u0304nya-ta\u0304')).toBe('śūnyatā');
    expect(normalizeSanskrit('prāṇa- vāyu')).toBe('prāṇavāyu');
    expect(normalizeSanskrit('dharma2')).toBe('dharma');
    expect(normalizeSanskrit('saṁgha')).toBe('saṃgha');
  });

  it('reads an ampersand between words as the avagraha', () => {
    expect(normalizeSanskrit('so&ham')).toBe("so'ham");
  });
});

describe('normalizeHeadword', () => {
  it('reads an Apte headword from the Devanagari its definition opens with', () => {
    expect(normalizeHeadword('ka', 'apte', 'पक्षः. invented')).toBe('pakṣaḥ');
    expect(normalizeHeadword('paxaH', 'apte', 'invented')).toBe('pakṣaḥ');
  });
});
