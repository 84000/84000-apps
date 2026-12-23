import {
  extractEquivalents,
  isDamaged,
  type EquivalentPattern,
  type TermSpelling,
} from './equivalents';

const terms = (
  text: string,
  pattern: EquivalentPattern,
  spelling: TermSpelling = 'iast',
) => extractEquivalents(text, pattern, spelling).map((e) => e.termNormalized);

describe('pipes', () => {
  it('takes the text between pipes, split by commas', () => {
    expect(terms('ka |buddhakara| {ref.} |dharma, saṃgha|', 'pipes')).toEqual([
      'buddhakara',
      'dharma',
      'saṃgha',
    ]);
  });

  it('splits terms at =', () => {
    expect(terms('|kuja = maṃgala|', 'pipes')).toEqual(['kuja', 'maṃgala']);
  });

  it('skips Tibetan caught by an unpaired pipe', () => {
    expect(terms('|nas gzhan| |kaścid|', 'pipes')).toEqual(['kaścid']);
  });

  it('skips a note between double pipes', () => {
    expect(terms('|dharma| ||or|| |saṃgha|', 'pipes')).toEqual([
      'dharma',
      'saṃgha',
    ]);
  });

  it('skips an unpaired pipe', () => {
    expect(terms('|dharma {ref. 1} |saṃgha|', 'pipes')).toEqual(['saṃgha']);
  });
});

describe('whole-definition', () => {
  it('takes the term and each variant in parentheses', () => {
    expect(terms('prema (preman. premaḥ)', 'whole-definition')).toEqual([
      'prema',
      'preman',
      'premaḥ',
    ]);
    expect(terms('malam', 'whole-definition')).toEqual(['malam']);
  });

  it('leaves out a note on how the word is formed', () => {
    expect(terms('latārka (latā+arka)', 'whole-definition')).toEqual([
      'latārka',
    ]);
  });
});

describe('term-list', () => {
  const glossary = (text: string) => terms(text, 'term-list', 'harvard-kyoto');

  it('keeps the form of a verb and not its root', () => {
    expect(glossary('upa-saM-/hR:upasaMharati')).toEqual(['upasaṃharati']);
    expect(glossary('upa-saM-/hR')).toEqual([]);
  });

  it('joins vowels at ^', () => {
    expect(glossary('kul^aGgAra')).toEqual(['kulāṅgāra']);
    expect(glossary('mah^opAya')).toEqual(['mahopāya']);
    expect(glossary('bhaya^opAya')).toEqual(['bhayopāya']);
    expect(glossary('tath^aiva')).toEqual(['tathaiva']);
    expect(glossary('s^upasthita')).toEqual(['sūpasthita']);
    expect(glossary('rUp^indriya')).toEqual(['rūpīndriya']);
  });

  it('gives each term once', () => {
    expect(glossary('prabhAsvara. pra-bhAsvara; zUnya')).toEqual([
      'prabhāsvara',
      'śūnya',
    ]);
  });

  it('keeps a damaged term as it is', () => {
    const damaged = 'caramaz_lR_zH%-parigraha';
    expect(isDamaged(damaged, 'harvard-kyoto')).toBe(true);
    expect(isDamaged('upa-saM-/hR:upasaMharati', 'harvard-kyoto')).toBe(false);
    expect(extractEquivalents(damaged, 'term-list', 'harvard-kyoto')).toEqual([
      { term: damaged, termNormalized: damaged },
    ]);
  });
});

describe('before-citation', () => {
  it.each([
    ['pādyam lo.ko.107', ['pādyam']],
    [
      'kri. gacchati — ngas ahaṃ vadāmi mi.ko.12ka/3; • vi. gāmī — kha',
      ['gacchati', 'gāmī'],
    ],
    [
      '1. gatiḥ — ngas ahaṃ vadāmi mi.ko.1ka; gamanam — kha 2. gāmī mi.ko.2ka',
      ['gatiḥ', 'gamanam', 'gāmī'],
    ],
    ['prathamaḥ, dvitīyaḥ — kha', ['prathamaḥ']],
    ['vi. = gzhan zhig prathamaḥ, dvitīyaḥ — kha', ['prathamaḥ']],
    ['prathamaḥ = gzhan zhig — kha', ['prathamaḥ']],
    ['vatsaḥ lo.ko.1', ['vatsaḥ']],
    ["so'pi — kha", ["so'pi"]],
    ["dga' ba — kha", []],
    ['= gzhan zhig/', []],
    ['nas prathamaḥ — kha', []],
    ['sna ghrāṇam — kha', []],
    ['tadyathā — kha', []],
    ['gzhan zhig — kha', []],
  ])('%s', (text, expected) => {
    expect(terms(text, 'before-citation')).toEqual(expected);
  });
});

describe('after-skt', () => {
  it.each([
    ['a heretic, Skt. tirthika\n* wood', ['tirthika']],
    ['a shore (Skt. tiira)', ['tiira']],
    ['one, "eka" Skt.; single', ['eka']],
    ['Skt. prajna and upaya. Two', ['prajna', 'upaya']],
    ['[Skt] water', []],
    ['Skt. for {ka}', []],
    ['Skt. For {ka}', []],
    ['Skt. Syn {ka}', []],
    ['"wheel master," Skt. chakravartin', ['chakravartin']],
    ['a title. Skt "in the language"', []],
  ])('%s', (text, expected) => {
    expect(terms(text, 'after-skt')).toEqual(expected);
  });
});
