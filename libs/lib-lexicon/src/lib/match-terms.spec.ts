import { fromEwts, tibetanSyllables } from '@eightyfourthousand/lib-tibetan';
import { matchName, matchText } from './match-terms';
import { queryForms } from './query-forms';
import { plainSyllables, TermIndex, type DictionaryForm } from './term-index';

const forms = (words: string[]): DictionaryForm[] =>
  words.map((form, position) => ({ form, position }));

const indexOf = (dictionaries: Record<string, string[]>) =>
  new TermIndex(
    new Map(
      Object.entries(dictionaries).map(([slug, words]) => [slug, forms(words)]),
    ),
  );

/** Each term a text finds in one dictionary, with how and which headword. */
const read = (words: string[], ...parts: string[]) =>
  (matchText(indexOf({ d: words }), ['d'], parts).get('d') ?? []).map(
    ({ wylie, match, position }) => [wylie, match, words[position]],
  );

const script = (ewts: string) => fromEwts(ewts);

describe('matchText', () => {
  it('takes the longest compound of each dictionary and reads on after it', () => {
    const text = [script('lha mkhar bla chu/')];
    const index = indexOf({
      a: ['lha mkhar bla', 'lha mkhar', 'mkhar bla', 'bla chu', 'lha'],
      b: ['lha mkhar', 'bla chu'],
    });
    const found = matchText(index, ['a', 'b'], text);
    expect(found.get('a')?.map((m) => m.wylie)).toEqual(['lha mkhar bla']);
    expect(found.get('b')?.map((m) => m.wylie)).toEqual([
      'lha mkhar',
      'bla chu',
    ]);
    expect(matchText(index, ['b'], text).get('b')).toEqual(found.get('b'));
  });

  it('lists a compound once however often it occurs, for every entry of it', () => {
    expect(
      read(['rgyal po', 'rgyal po'], script('rgyal po/ rgyal po/ rgyal po/')),
    ).toEqual([
      ['rgyal po', 'as-written', 'rgyal po'],
      ['rgyal po', 'as-written', 'rgyal po'],
    ]);
  });

  it('gives the term in script, with no closing tsheg', () => {
    const [match] =
      matchText(indexOf({ d: ["sems dpa'"] }), ['d'], ['སེམས་དཔའི་']).get(
        'd',
      ) ?? [];
    expect(match).toMatchObject({ wylie: "sems dpa'", tibetan: 'སེམས་དཔའ' });
  });

  it.each([
    ["sems dpa'i", "sems dpa'"],
    ['sems dpas', "sems dpa'"],
    ['sems dpar', "sems dpa'"],
    ['rgyal pos', 'rgyal po'],
    ['rdo rjer', 'rdo rje'],
    ["mchod pa'o", 'mchod pa'],
    ["ston pa'am", 'ston pa'],
    ["yum pa'ang", 'yum pa'],
  ])('finds %s under %s', (written, plain) => {
    expect(read([plain], script(`${written}/`))).toEqual([
      [plain, 'particle-removed', plain],
    ]);
  });

  it('reads the particle where the script has two readings', () => {
    expect(read(["dbang mnga'"], 'དབང་མངས།')).toEqual([
      ["dbang mnga'", 'particle-removed', "dbang mnga'"],
    ]);
    expect(read(["ri dga'"], 'རི་དགས།')).toEqual([
      ["ri dga'", 'particle-removed', "ri dga'"],
    ]);
  });

  it('gives each plain form a dictionary has', () => {
    expect(read(['bla dpa', "bla dpa'"], script('bla dpas/'))).toEqual([
      ['bla dpa', 'particle-removed', 'bla dpa'],
      ["bla dpa'", 'particle-removed', "bla dpa'"],
    ]);
  });

  it('keeps the form as written where a dictionary has it', () => {
    expect(read(['rgyal pos', 'rgyal po'], script('rgyal pos/'))).toEqual([
      ['rgyal pos', 'as-written', 'rgyal pos'],
    ]);
  });

  it('leaves a final s after a consonant alone', () => {
    expect(read(['chos rig'], script('chos rigs/'))).toEqual([]);
  });

  it('takes a longer plain form before a shorter one as written', () => {
    expect(
      read(['khang bzang', 'khang bzang rtse'], script("khang bzang rtse'i/")),
    ).toEqual([['khang bzang rtse', 'particle-removed', 'khang bzang rtse']]);
  });

  it.each([
    ['a shad', 'ཤར།ཕྱོགས་'],
    ['a shad and a space', 'ཤར། ཕྱོགས་'],
    ['a shad at the end of a line', 'ཤར།\nཕྱོགས་'],
    ['a space', 'ཤར ཕྱོགས་'],
    ['a bracket', 'ཤར་༼ཕྱོགས་༽'],
  ])('reads no compound across %s', (_what, text) => {
    expect(read(['shar phyogs'], text)).toEqual([]);
    expect(read(['shar phyogs'], 'ཤར་ཕྱོགས་')).toHaveLength(1);
  });

  it.each([
    ['a line break', ['ཤར་\nཕྱོགས།']],
    ['a line break with a space', ['ཤར་ \nཕྱོགས།']],
    ['a folio side', ['ཤར་', 'ཕྱོགས།']],
  ])('reads a compound across %s', (_what, parts) => {
    expect(read(['shar phyogs'], ...parts)).toHaveLength(1);
  });

  it('reads no compound across a shad that ends a side', () => {
    expect(read(['shar phyogs'], 'ཤར།', 'ཕྱོགས།')).toEqual([]);
  });

  it.each([null, '', '\n'])('reads no compound past a side with %j', (side) => {
    const found = matchText(
      indexOf({ d: ['shar phyogs'] }),
      ['d'],
      ['ཤར་', side, 'ཕྱོགས།'],
    );
    expect(found.get('d')).toEqual([]);
  });

  it('gives a single syllable no line', () => {
    expect(read(['chos', 'zhu'], 'ཆོས། ཞུས།')).toEqual([]);
  });

  it.each([
    ['མི་གཡོ་བ།', 'mi g.yo ba', ['mi g.yo ba', 'mi gyo ba'], ['mi yo ba']],
    ['རི་དགས།', 'ri dgas', ['ri dags', 'ri dgas'], ["ri dga'"]],
    [
      'པདྨ་དཀར་པོ།',
      'pad+ma dkar po',
      ['pad ma dkar po', 'padma dkar po', 'pad+ma dkar po'],
      ['pad dkar po'],
    ],
  ])('spells %s as the search does', (text, wylie, spelled, others) => {
    const found = read([...others, ...spelled], text);
    expect(found.map(([, , headword]) => headword)).toEqual(spelled);
    for (const [term, match, headword] of found) {
      expect(term).toBe(wylie);
      expect(match).toBe(
        headword === wylie ? 'as-written' : 'spelling-variant',
      );
    }
  });

  it('matches a long compound past the limit on a search request', () => {
    const long = Array.from({ length: 900 }, () => 'mi').join(' ');
    expect(read([`${long} gyo ba`], `${script(long)}་གཡོ་བ།`)).toHaveLength(1);
  });

  it('gives the lookup key a term matched', () => {
    const index = new TermIndex(
      new Map([['d', [{ form: 'sgron ma', position: 4, key: 'sgron‑ma' }]]]),
    );
    expect(matchText(index, ['d'], ['སྒྲོན་མ།']).get('d')).toEqual([
      {
        wylie: 'sgron ma',
        tibetan: 'སྒྲོན་མ',
        match: 'as-written',
        position: 4,
        key: 'sgron‑ma',
      },
    ]);
  });

  it('agrees with looking every compound up as the search does', () => {
    const syllables = [
      'པདྨ',
      'དགས',
      'གཡོ',
      'དཔའི',
      'རྗེས',
      'མ',
      'པོ',
      'རྡོ',
      'དཔའ',
      'རི',
    ];
    const words = [
      'pad ma dags',
      'padma',
      'pad+ma ma',
      'rdo rje',
      "ma dpa'",
      'ma dpa',
      'gyo ma',
      'g.yo ma po',
      'ri dags',
      'ri dgas ma',
      "ri dga'",
      'po ma',
      'ma ma ma',
      'rje ma',
      "dpa'i ma",
      'gyo dags gyo',
      'rdo ri po',
    ];
    // A fixed sequence that looks random, so a failure can be repeated.
    let seed = 7;
    const next = (below: number) =>
      (seed = (seed * 48_271) % 2_147_483_647) % below;
    const text = Array.from(
      { length: 6_000 },
      () => syllables[next(syllables.length)] + (next(9) ? '་' : '། '),
    ).join('');

    const expected = new Set<string>();
    for (const clause of text.split('། ')) {
      const own = tibetanSyllables(clause, 'unicode').map(
        ({ ewts, start, end }) => ({
          wylie: ewts,
          tibetan: clause.slice(start, end),
        }),
      );
      const lookUp = (compound: typeof own, plain: boolean) => {
        const query = compound.map(({ tibetan }) => tibetan).join('་');
        const { variants } = queryForms(query, 'bo')[0];
        const exact = compound.map(({ wylie }) => wylie).join(' ');
        return words.flatMap((word) => {
          if (word !== exact && !variants.includes(word)) return [];
          const how = word === exact ? 'as-written' : 'spelling-variant';
          return [`${exact}|${plain ? 'particle-removed' : how}|${word}`];
        });
      };
      for (let start = 0; start < own.length; ) {
        let taken = 1;
        for (let end = own.length; end > start + 1; end -= 1) {
          const compound = own.slice(start, end);
          let found = lookUp(compound, false);
          if (!found.length) {
            found = plainSyllables(compound[compound.length - 1], true).flatMap(
              (plain) => lookUp([...compound.slice(0, -1), plain], true),
            );
          }
          if (!found.length) continue;
          for (const line of found) expected.add(line);
          taken = end - start;
          break;
        }
        start += taken;
      }
    }
    const lines = read(words, text).map((line) => line.join('|'));
    expect(expected.size).toBeGreaterThan(10);
    expect(lines.sort()).toEqual([...expected].sort());
  });
});

describe('matchName', () => {
  const index = indexOf({
    a: ['bla ma', 'chos', 'zhu', 'gyo', 'rgyal po', 'bla'],
    b: ['bla ma'],
  });
  const find = (name: string) =>
    [...matchName(index, name)].map(([slug, matches]) => [
      slug,
      ...matches.map(({ wylie, match }) => `${wylie} ${match}`),
    ]);

  it.each(['བླ་མ', 'བླ་མ།', 'bla ma', 'bla ma/'])('reads %s whole', (name) => {
    expect(find(name)).toEqual([
      ['a', 'bla ma as-written'],
      ['b', 'bla ma as-written'],
    ]);
    expect(matchName(index, name).get('b')?.[0].tibetan).toBe('བླ་མ');
  });

  it('matches a single syllable as written or as another spelling', () => {
    expect(find('ཆོས')).toEqual([['a', 'chos as-written']]);
    expect(find('གཡོ')).toEqual([['a', 'g.yo spelling-variant']]);
  });

  it('keeps the particle of a single syllable, not of a compound', () => {
    expect(find('ཞུས')).toEqual([]);
    expect(find('རྒྱལ་པོས')).toEqual([['a', 'rgyal po particle-removed']]);
  });

  it('finds nothing for a longer name or an empty one', () => {
    expect(find('བླ་མ་རྒྱལ་པོ')).toEqual([]);
    expect(find('།')).toEqual([]);
    expect(find('')).toEqual([]);
  });
});
