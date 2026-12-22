import { incrementLabel, decrementLabel, renumberLabelsFrom } from './labels';

describe('incrementLabel', () => {
  it('should increment the last component of a dotted label', () => {
    expect(incrementLabel('1.5')).toBe('1.6');
  });

  it('should increment a single-component label', () => {
    expect(incrementLabel('3')).toBe('4');
  });

  it('should increment a deeply nested label', () => {
    expect(incrementLabel('1.2.3')).toBe('1.2.4');
  });

  it('should increment at a specific depth', () => {
    expect(incrementLabel('1.5', 0)).toBe('2.5');
  });

  it('should increment the middle component of a three-part label', () => {
    expect(incrementLabel('1.5.3', 1)).toBe('1.6.3');
  });

  it('should handle zero as the last component', () => {
    expect(incrementLabel('1.0')).toBe('1.1');
  });

  it('should handle empty string', () => {
    expect(incrementLabel('')).toBe('1');
  });
});

describe('decrementLabel', () => {
  it('should decrement the last component of a dotted label', () => {
    expect(decrementLabel('1.5')).toBe('1.4');
  });

  it('should decrement a single-component label', () => {
    expect(decrementLabel('3')).toBe('2');
  });

  it('should decrement a deeply nested label', () => {
    expect(decrementLabel('1.2.3')).toBe('1.2.2');
  });

  it('should decrement at a specific depth', () => {
    expect(decrementLabel('1.5', 0)).toBe('0.5');
  });

  it('should decrement the middle component of a three-part label', () => {
    expect(decrementLabel('1.5.3', 1)).toBe('1.4.3');
  });

  it('should clamp at zero and not go negative', () => {
    expect(decrementLabel('1.0')).toBe('1.0');
  });

  it('should clamp a single zero', () => {
    expect(decrementLabel('0')).toBe('0');
  });

  it('should handle empty string', () => {
    expect(decrementLabel('')).toBe('0');
  });
});

describe('incrementLabel and decrementLabel are inverses', () => {
  it('decrement after increment returns the original label', () => {
    const original = '1.5';
    expect(decrementLabel(incrementLabel(original))).toBe(original);
  });

  it('increment after decrement returns the original label', () => {
    const original = '2.3';
    expect(incrementLabel(decrementLabel(original))).toBe(original);
  });

  it('roundtrips at a specific depth', () => {
    const original = '4.7.2';
    expect(decrementLabel(incrementLabel(original, 1), 1)).toBe(original);
  });
});

describe('normalizeLabelsAfter helpers', () => {
  it('incrementLabel of empty string produces "1"', () => {
    expect(incrementLabel('')).toBe('1');
  });

  it('repeated incrementLabel produces a contiguous sequence', () => {
    let label = '1.2';
    const sequence = [label];
    for (let i = 0; i < 4; i++) {
      label = incrementLabel(label);
      sequence.push(label);
    }
    expect(sequence).toEqual(['1.2', '1.3', '1.4', '1.5', '1.6']);
  });

  it('repeated incrementLabel produces a contiguous sequence for single-component labels', () => {
    let label = '3';
    const sequence = [label];
    for (let i = 0; i < 3; i++) {
      label = incrementLabel(label);
      sequence.push(label);
    }
    expect(sequence).toEqual(['3', '4', '5', '6']);
  });

  it('repeated incrementLabel produces a contiguous sequence for deeply nested labels', () => {
    let label = '2.1.4';
    const sequence = [label];
    for (let i = 0; i < 3; i++) {
      label = incrementLabel(label);
      sequence.push(label);
    }
    expect(sequence).toEqual(['2.1.4', '2.1.5', '2.1.6', '2.1.7']);
  });
});

describe('renumberLabelsFrom', () => {
  it('renumbers the run after the anchor', () => {
    const labels = ['1', '2', '2', '3', '4'];
    expect([...renumberLabelsFrom(labels, 1)]).toEqual([
      [2, '3'],
      [3, '4'],
      [4, '5'],
    ]);
  });

  it('returns nothing when the run is already consistent', () => {
    expect(renumberLabelsFrom(['1', '2', '3'], 0).size).toBe(0);
  });

  it('stops as soon as a label already holds its expected value', () => {
    // A split at the top of a long work must not rewrite every label below it.
    const labels = ['1', '1', '3', '4'];
    expect([...renumberLabelsFrom(labels, 0)]).toEqual([[1, '2']]);
  });

  it('renumbers its own depth, children following their parent', () => {
    const labels = ['1.1', '1.1', '1.1.1', '1.4'];
    expect([...renumberLabelsFrom(labels, 0)]).toEqual([
      [1, '1.2'],
      [2, '1.2.1'],
      [3, '1.3'],
    ]);
  });

  it("gives children their renumbered parent's number", () => {
    const labels = ['1', '3', '3.1', '3.2', '4'];
    expect([...renumberLabelsFrom(labels, 0)]).toEqual([
      [1, '2'],
      [2, '2.1'],
      [3, '2.2'],
      [4, '3'],
    ]);
  });

  it("gives the anchor's children its number when the caller set it", () => {
    const labels = ['1', '2.1', '3'];
    expect([...renumberLabelsFrom(labels, 0, undefined, '2')]).toEqual([
      [1, '1.1'],
      [2, '2'],
    ]);
  });

  it('stops at a shallower label', () => {
    const labels = ['1.1', '1.1', '2', '2.1'];
    expect([...renumberLabelsFrom(labels, 0)]).toEqual([[1, '1.2']]);
  });

  it('stops at a label under a different parent', () => {
    const labels = ['1.1', '1.1', '2.5'];
    expect([...renumberLabelsFrom(labels, 0)]).toEqual([[1, '1.2']]);
  });

  it('returns nothing for an anchor outside the list', () => {
    expect(renumberLabelsFrom(['1'], 9).size).toBe(0);
  });
});

describe('renumberLabelsFrom with per-Toh variants', () => {
  const run = (labels: string[], tohs: (string | undefined)[], from = 0) =>
    Object.fromEntries(renumberLabelsFrom(labels, from, tohs));

  it('gives variants of one passage the same number', () => {
    // n.5 was deleted: the anchor is n.4, and n.10 has a variant per text.
    const labels = ['n.4', 'n.6', 'n.10', 'n.10', 'n.11'];
    const tohs = [undefined, undefined, 'toh145', 'toh847', undefined];
    expect(run(labels, tohs)).toEqual({
      1: 'n.5',
      2: 'n.6',
      3: 'n.6',
      4: 'n.7',
    });
  });

  it('keeps going past a variant that already has the right number', () => {
    const labels = ['n.4', 'n.6', 'n.6', 'n.7'];
    const tohs = [undefined, 'toh145', 'toh847', undefined];
    expect(run(labels, tohs)).toEqual({ 1: 'n.5', 2: 'n.5', 3: 'n.6' });
  });

  it("keeps the anchor's variant on the anchor's number", () => {
    const labels = ['n.5', 'n.6', 'n.7'];
    const tohs = ['toh145', 'toh847', undefined];
    expect(run(labels, tohs)).toEqual({});
    expect(run(['n.5', 'n.5', 'n.7'], tohs)).toEqual({ 2: 'n.6' });
  });

  it('treats equal labels without a toh as separate passages', () => {
    expect(run(['n.1', 'n.1', 'n.1'], [])).toEqual({ 1: 'n.2', 2: 'n.3' });
  });
});
