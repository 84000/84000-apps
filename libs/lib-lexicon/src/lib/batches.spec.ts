import { batches } from './batches';

const split = (rows: string[], limits: { rows: number; bytes: number }) => [
  ...batches(rows, limits),
];

describe('batches', () => {
  it('splits by number of rows', () => {
    expect(split(['a', 'b', 'c'], { rows: 2, bytes: 100 })).toEqual([
      ['a', 'b'],
      ['c'],
    ]);
  });

  it('splits by size in bytes, not characters', () => {
    // Each row is 5 bytes of JSON: two quotes and three bytes of text.
    expect(split(['ཀ', 'ཁ', 'ག'], { rows: 10, bytes: 10 })).toEqual([
      ['ཀ', 'ཁ'],
      ['ག'],
    ]);
  });

  it('gives a row over the byte limit its own batch', () => {
    const large = 'x'.repeat(50);
    expect(split(['a', large, 'b'], { rows: 10, bytes: 20 })).toEqual([
      ['a'],
      [large],
      ['b'],
    ]);
  });

  it('yields nothing for no rows', () => {
    expect(split([], { rows: 2, bytes: 100 })).toEqual([]);
  });
});
