import { anchorOfLine } from './anchors';

describe('anchorOfLine', () => {
  it('reads the anchor a line starts with', () => {
    expect(anchorOfLine('[p-df68f324 1.2] Thus did I hear')).toBe('p-df68f324');
    expect(anchorOfLine('[b-14c3703f] ## Texts')).toBe('b-14c3703f');
    expect(anchorOfLine('Thus [p-df68f324]')).toBeNull();
  });
});
