import { toEwts } from './ewts';
import { fromEwts, fromEwtsWithWarnings } from './from-ewts';

describe('fromEwts', () => {
  // The house profile examples of `toEwts`, read the other way.
  it.each([
    ['’das', 'འདས'],
    ['pa’i', 'པའི'],
    ['lcang lo can', 'ལྕང་ལོ་ཅན'],
    ['phyag na rdo rje gsang ba bstan pa', 'ཕྱག་ན་རྡོ་རྗེ་གསང་བ་བསྟན་པ'],
    ['bsgyur ba’o/ /slad kyis', 'བསྒྱུར་བའོ། །སླད་ཀྱིས'],
    ['b+ha', 'བྷ'],
    ['tan+t+ra', 'ཏནྟྲ'],
    ['ts+tsha', 'ཙྪ'],
    ['sha~M', 'ཤྃ'],
    ['hU~M', 'ཧཱུྃ'],
    ['bAn', 'བཱན'],
    ['pA Ni', 'པཱ་ཎི'],
    ['badzra', 'བཛྲ'],
    ['bsgrub', 'བསྒྲུབ'],
    ['rgyud ’bum', 'རྒྱུད་འབུམ'],
  ])('%s -> %s', (ewts, tibetan) => {
    expect(fromEwtsWithWarnings(ewts)).toEqual({ tibetan, warnings: [] });
  });

  it.each([
    // prefixes, superscribed, subscribed and suffixed letters
    ['brgya', 'བརྒྱ'],
    ['bsgrubs', 'བསྒྲུབས'],
    ['dkar', 'དཀར'],
    ['mkha’ ’gro', 'མཁའ་འགྲོ'],
    ['dbang phyug', 'དབང་ཕྱུག'],
    ['grwa', 'གྲྭ'],
    ['lha mo', 'ལྷ་མོ'],
    // a dot separates a prefix from a letter it could stack with
    ['g.yag', 'གཡག'],
    ['gya', 'གྱ'],
    // the a-chen carries a vowel with no letter before it
    ['o rgyan', 'ཨོ་རྒྱན'],
    ['a', 'ཨ'],
    ['oM', 'ཨོཾ'],
    // the a-chung after a syllable
    ['ba’am', 'བའམ'],
    ['bu’i', 'བུའི'],
    // Sanskrit
    ['pad+ma', 'པདྨ'],
    ['shrI', 'ཤྲཱི'],
    ['k+Sha', 'ཀྵ'],
  ])('%s -> %s', (ewts, tibetan) => {
    expect(fromEwts(ewts).normalize('NFD')).toBe(tibetan.normalize('NFD'));
    expect(toEwts(fromEwts(ewts))).toBe(ewts);
  });

  it('reads a straight apostrophe as the a-chung', () => {
    expect(fromEwts("'jam dpal")).toBe('འཇམ་དཔལ');
  });

  it('adds a final shad as a name is written: none after ga or ka, a tsheg first after nga', () => {
    const shad = (ewts: string) => fromEwts(ewts, { finalShad: 'add' });
    expect(shad('sems')).toBe('སེམས།');
    expect(shad('dbang phyug')).toBe('དབང་ཕྱུག');
    expect(shad('byang')).toBe('བྱང་།');
    expect(shad('sems')).not.toBe(fromEwts('sems'));
    expect(shad('rgyal po/')).toBe('རྒྱལ་པོ།');
    expect(shad('dang /')).toBe('དང་།');
    expect(shad('')).toBe('');
  });

  it('warns about a syllable EWTS cannot spell, and keeps its text', () => {
    expect(fromEwtsWithWarnings('Sangs rgyas')).toEqual({
      tibetan: 'Sangs་རྒྱས',
      warnings: ['"Sangs" is not a syllable EWTS can spell.'],
    });
    expect(fromEwtsWithWarnings('rnal’byor').warnings).toEqual([
      '"rnal’byor" is not a syllable EWTS can spell.',
    ]);
  });

  it('warns when the script reads back as other Wylie', () => {
    // Plain EWTS, where the house profile writes the stack with `+`
    expect(fromEwtsWithWarnings('bha')).toEqual({
      tibetan: 'བྷ',
      warnings: ['The script reads back as "b+ha", not "bha".'],
    });
    // One Unicode spelling with two readings
    expect(fromEwtsWithWarnings('dags').warnings).toEqual([
      'The script reads back as "dgas", not "dags".',
    ]);
  });
});
