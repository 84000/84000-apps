import { readTibetan } from './tibetan-entry';

describe('readTibetan', () => {
  it('reads script, generating its Wylie', () => {
    expect(readTibetan('མཐོ་རིས།')).toEqual({
      typed: 'script',
      wylie: 'mtho ris',
      script: 'མཐོ་རིས།',
      warnings: [],
      refusal: null,
    });
  });

  it('reads Wylie, spelling its script with the stored final shad', () => {
    expect(readTibetan('mtho ris')).toMatchObject({
      typed: 'wylie',
      wylie: 'mtho ris',
      script: 'མཐོ་རིས།',
      refusal: null,
    });
    expect(readTibetan('dkon mchog').script).toBe('དཀོན་མཆོག');
    expect(readTibetan('byang').script).toBe('བྱང་།');
  });

  it('writes typed Wylie in the house form: a curly a-chung, single spaces', () => {
    expect(readTibetan("'od  gsal")).toMatchObject({
      wylie: '’od gsal',
      script: 'འོད་གསལ།',
    });
  });

  it('refuses Wylie whose script would not read back as it, never giving Latin script', () => {
    const read = readTibetan('mtho qqq');
    expect(read.typed).toBe('wylie');
    expect(read.refusal).toContain('Correct the Wylie');
  });

  it('refuses script mixed with Latin letters', () => {
    const read = readTibetan('སངས་ rgyas');
    expect(read.typed).toBe('script');
    expect(read.refusal).toContain('not both');
    expect(readTibetan('སངས་རྒྱས་ ā').refusal).toContain('not both');
  });

  it('writes single spaces in Wylie generated from script', () => {
    expect(readTibetan('སངས་  རྒྱས།').wylie).not.toMatch(/\s{2}/);
  });

  it('warns when capitals spell other letters, and not for lower case', () => {
    const read = readTibetan("Sha ri'i bu");
    expect(read.refusal).toBeNull();
    expect(read.warnings.join(' ')).toContain('Capital letters');
    expect(read.warnings.join(' ')).toContain(
      readTibetan("sha ri'i bu").script,
    );
    expect(readTibetan("sha ri'i bu").warnings).toEqual([]);
  });

  it('does not warn about capital vowels or M in Sanskrit', () => {
    for (const text of ['oM', 'hUM', 'shrI', 'nA ga']) {
      expect(readTibetan(text).warnings).toEqual([]);
    }
  });
});
