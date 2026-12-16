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
});
