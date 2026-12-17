import { textDifferences, textUnits } from './text-differences';

const pieces = (text: string, ranges: { start: number; end: number }[]) =>
  ranges.map(({ start, end }) => text.slice(start, end));

describe('textUnits', () => {
  it('splits Latin text into words and punctuation, Tibetan into syllables', () => {
    expect(
      textUnits('The word བྱང་ཆུབ། means awakening.').map(({ text }) => text),
    ).toEqual(['The', 'word', 'བྱང', 'ཆུབ', '།', 'means', 'awakening', '.']);
  });
});

describe('textDifferences', () => {
  it('marks only the differing words', () => {
    const a = 'the quick brown fox';
    const b = 'the quick red fox';
    const found = textDifferences(a, b);
    if (found.identical) throw new Error('not identical');
    expect(pieces(a, found.removed)).toEqual(['brown']);
    expect(pieces(b, found.added)).toEqual(['red']);
  });

  it('compares Tibetan syllable by syllable', () => {
    const a = 'བྱང་ཆུབ་སེམས་དཔའ་';
    const b = 'བྱང་ཆུབ་སེམས་དཔའི་';
    const found = textDifferences(a, b);
    if (found.identical) throw new Error('not identical');
    expect(pieces(a, found.removed)).toEqual(['དཔའ']);
    expect(pieces(b, found.added)).toEqual(['དཔའི']);
  });

  it('joins neighbouring changed words into one range', () => {
    const a = 'a very quick brown fox';
    const found = textDifferences(a, 'a slow fox');
    if (found.identical) throw new Error('not identical');
    expect(pieces(a, found.removed)).toEqual(['very quick brown']);
  });

  it('ignores differences only in spaces and line breaks', () => {
    expect(
      textDifferences(
        'Form is  emptiness;\nemptiness is form.',
        'Form is emptiness; emptiness is form.',
      ),
    ).toEqual({ identical: true });
    const found = textDifferences('a b  c', 'a b c d');
    if (found.identical) throw new Error('not identical');
    expect(found.removed).toEqual([]);
    expect(pieces('a b c d', found.added)).toEqual(['d']);
  });

  it('treats texts differing only in tsheg as identical', () => {
    expect(
      textDifferences(
        '\u0F56\u0FB1\u0F44\u0F0B\u0F46\u0F74\u0F56\u0F0B',
        '\u0F56\u0FB1\u0F44\u0F0B\u0F46\u0F74\u0F56',
      ),
    ).toEqual({ identical: true });
  });
});
