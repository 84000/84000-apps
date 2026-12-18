import { labelsAfterMove } from './move-labels';

/**
 * The labels after moving positions `from` to `from + count` of `labels` so
 * the run starts at `to` in the new order.
 */
const move = (labels: string[], from: number, count: number, to: number) => {
  const ids = labels.map((_, i) => i);
  const run = ids.slice(from, from + count);
  const rest = [...ids.slice(0, from), ...ids.slice(from + count)];
  const order = [...rest.slice(0, to), ...run, ...rest.slice(to)];
  const after = order.map((id) => labels[id]);
  const changes = labelsAfterMove({
    labels: after,
    start: to,
    end: to + count,
    first: 0,
    // Where the passage that followed the run is now.
    source: from + count < labels.length ? order.indexOf(from + count) : -1,
  });
  return after.map((label, at) => changes.get(at) ?? label);
};

describe('labelsAfterMove', () => {
  it('closes up the series it left and numbers it where it landed', () => {
    expect(move(['1.1', '1.2', '1.3', '1.4', '1.5'], 0, 1, 2)).toEqual([
      '1.1',
      '1.2',
      '1.3',
      '1.4',
      '1.5',
    ]);
  });

  it('moves a passage up', () => {
    expect(move(['1', '2', '3', '4', '5'], 3, 1, 1)).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
    ]);
  });

  it("gives children their parent's new number", () => {
    const labels = ['1.1', '1.2', '1.2.1', '1.2.2', '1.3', '1.4', '1.5'];
    // 1.2 and its children land after 1.4.
    const after = move(labels, 1, 3, 3);
    expect(after).toEqual([
      '1.1',
      '1.2',
      '1.3',
      '1.4',
      '1.4.1',
      '1.4.2',
      '1.5',
    ]);
  });

  it('numbers a passage moved to the start of its series', () => {
    // A chapter heading, then its passages; 1.3 moves to the top.
    expect(move(['1', '1.1', '1.2', '1.3'], 3, 1, 1)).toEqual([
      '1',
      '1.1',
      '1.2',
      '1.3',
    ]);
  });

  it('closes up when the first passage of a series leaves', () => {
    expect(move(['1', '1.1', '1.2', '1.3'], 1, 1, 3)).toEqual([
      '1',
      '1.1',
      '1.2',
      '1.3',
    ]);
  });

  it('renumbers both series when a passage moves between them', () => {
    const labels = ['1', '1.1', '1.2', '1.3', '2', '2.1', '2.2'];
    // 1.2 lands after 2.1.
    expect(move(labels, 2, 1, 5)).toEqual([
      '1',
      '1.1',
      '1.2',
      '2',
      '2.1',
      '2.2',
      '2.3',
    ]);
  });

  it('changes nothing for unlabelled passages', () => {
    const changes = labelsAfterMove({
      labels: ['', '', ''],
      start: 2,
      end: 3,
      first: 0,
      source: 0,
    });
    expect(changes.size).toBe(0);
  });
});
