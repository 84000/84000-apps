import { afterPrefix, queryForms } from './query-forms';

const only = (query: string, language: 'bo' | 'sa' | 'en') =>
  queryForms(query, language)[0];

describe('queryForms', () => {
  it.each([
    ['བྱང་ཆུབ་སེམས', ['bo']],
    ['प्रभास्वर', ['sa']],
    ['byang chub sems', ['bo', 'sa', 'en']],
    ['prabhāsvara', ['bo', 'sa', 'en']],
  ])('reads %s in %j', (query, languages) => {
    expect(queryForms(query).map((form) => form.language)).toEqual(languages);
  });

  it('reads a query only in the language it is given', () => {
    expect(queryForms('byang chub', 'bo')).toHaveLength(1);
  });

  it.each(['བྱང་ཆུབ་སེམས', 'བྱང་ཆུབ་སེམས།', 'byang chub sems/'])(
    'compares %s as Wylie',
    (query) => {
      expect(only(query, 'bo').exact).toBe('byang chub sems');
    },
  );

  it.each(['प्रभास्वर', 'prabhāsvara', 'PRABHĀSVARA'])(
    'compares %s as lower-case IAST',
    (query) => {
      expect(only(query, 'sa').exact).toBe('prabhāsvara');
    },
  );

  it('compares English as the import stores it, ignoring case', () => {
    expect(only('Wish-Fulfilling  Jewel', 'en')).toEqual({
      language: 'en',
      exact: 'wishfulfilling jewel',
      variants: [],
    });
  });
});

describe('Tibetan spelling variants', () => {
  it.each([
    ['mi g.yo ba', ['mi gyo ba']],
    ['mi gyo ba', ['mi g.yo ba']],
    ['gyur', ['g.yur']],
    ['byang chub sems', []],
    // The dot matters only at the start of a syllable.
    ['bsgyur ba', []],
  ])('%s has %j', (query, variants) => {
    expect(only(query, 'bo').variants).toEqual(variants);
  });

  it('spells each syllable both ways', () => {
    expect(only('g.yo gyur', 'bo').variants.sort()).toEqual([
      'g.yo g.yur',
      'gyo g.yur',
      'gyo gyur',
    ]);
  });

  it('spells a long phrase one way throughout', () => {
    const phrase = Array(40).fill('gya').join(' ');
    expect(only(phrase, 'bo').variants).toEqual([
      Array(40).fill('g.ya').join(' '),
    ]);
  });
});

describe('Sanskrit spelling variants', () => {
  it.each(['vyūha', 'vyūhaḥ', 'vyūham', 'vyūhaṃ'])(
    '%s finds the other endings',
    (query) => {
      const { exact, variants } = only(query, 'sa');
      expect(exact).toBe(query);
      expect([exact, ...variants].sort()).toEqual([
        'vyūha',
        'vyūham',
        'vyūhaḥ',
        'vyūhaṃ',
      ]);
    },
  );

  it('gives another vowel only the visarga', () => {
    expect(only('bhikṣu', 'sa').variants).toEqual(['bhikṣuḥ']);
    expect(only('bhikṣuḥ', 'sa').variants).toEqual(['bhikṣu']);
  });
});

describe('afterPrefix', () => {
  it.each([
    ['byang chub', 'byang chuc'],
    ['ā', 'Ă'],
    ['a\ud7ff', 'a\ue000'],
  ])('%j ends before %j', (prefix, end) => {
    expect(afterPrefix(prefix)).toBe(end);
  });
});
