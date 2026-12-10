import { wylieSearchTerm } from './wylie-term';

describe('wylieSearchTerm', () => {
  it('converts a Tibetan-script query to Wylie', () => {
    expect(wylieSearchTerm('བྱང་ཆུབ་སེམས་དཔའ')).toBe('byang chub sems dpa’');
  });

  it('ignores a trailing tsheg or shad', () => {
    const plain = wylieSearchTerm('བྱང་ཆུབ་སེམས་དཔའ');
    expect(wylieSearchTerm('བྱང་ཆུབ་སེམས་དཔའ་')).toBe(plain);
    expect(wylieSearchTerm('བྱང་ཆུབ་སེམས་དཔའ།')).toBe(plain);
    expect(wylieSearchTerm('བྱང་ཆུབ་སེམས་དཔའ་། ')).toBe(plain);
  });

  it('leaves a Latin query and a regex alone', () => {
    expect(wylieSearchTerm("byang chub sems dpa'")).toBeUndefined();
    expect(wylieSearchTerm('བྱང་ཆུབ', true)).toBeUndefined();
    expect(wylieSearchTerm('།')).toBeUndefined();
  });
});
