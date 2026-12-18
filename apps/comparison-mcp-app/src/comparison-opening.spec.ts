import { createComparisonOpening, toComparisonSet } from './comparison-opening';

const set = {
  title: 'Chapter 1',
  columns: [
    { id: 'bo', label: 'Tibetan' },
    { id: 'en', label: 'English' },
  ],
  items: [
    {
      id: 'i1',
      cells: {
        bo: { folio: { toh: 'toh44', folio: 105, side: 'b' } },
        en: {
          options: [
            { id: 'a', text: 'x' },
            { id: 'b', text: 'y' },
          ],
        },
      },
    },
    { id: 'i2', cells: { en: { text: 'English' } } },
  ],
};
const text = (body: unknown, isError?: boolean) => ({
  content: [{ type: 'text', text: JSON.stringify(body) }],
  ...(isError ? { isError } : {}),
});
const accepted = text({ ok: true, items: 2, message: 'open' });

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('toComparisonSet', () => {
  it('keeps a set with the comparison shape', () => {
    expect(toComparisonSet(set)).toEqual(set);
  });

  it('reads a null optional field as absent', () => {
    expect(
      toComparisonSet({
        ...set,
        title: null,
        diff: null,
        items: [
          { id: 'i2', label: null, cells: { en: { text: 'x', marks: null } } },
        ],
      }),
    ).toEqual({
      columns: set.columns,
      items: [{ id: 'i2', cells: { en: { text: 'x' } } }],
    });
  });

  it.each([
    ['no arguments', undefined],
    ['no items', { ...set, items: [] }],
    ['no columns', { ...set, columns: [] }],
    ['an item without cells', { ...set, items: [{ id: 'i' }] }],
    [
      'a cell of no kind',
      { ...set, items: [{ id: 'i', cells: { en: { label: 'x' } } }] },
    ],
  ])('rejects %s', (_, args) => {
    expect(toComparisonSet(args)).toBeUndefined();
  });
});

describe('createComparisonOpening', () => {
  it('opens on the input once the result accepts it', async () => {
    const opening = createComparisonOpening();
    opening.toolInput(set);
    opening.toolResult(accepted);

    await expect(opening.resolve()).resolves.toEqual({
      status: 'ready',
      set,
    });
  });

  it('waits for the input when the result comes first', async () => {
    const opening = createComparisonOpening();
    opening.toolResult(accepted);
    opening.toolInput(set);

    await expect(opening.resolve()).resolves.toMatchObject({ status: 'ready' });
  });

  it('shows nothing of a refused set, only its problems', async () => {
    const opening = createComparisonOpening();
    opening.toolInput(set);
    opening.toolResult(
      text({ ok: false, problems: ['Item ids must be unique: "i1".'] }, true),
    );

    await expect(opening.resolve()).resolves.toEqual({
      status: 'refused',
      problems: ['Item ids must be unique: "i1".'],
    });
  });

  it('gives the text of a refusal that is not JSON', async () => {
    const opening = createComparisonOpening();
    opening.toolResult({
      content: [{ type: 'text', text: 'Input validation error' }],
      isError: true,
    });

    await expect(opening.resolve()).resolves.toEqual({
      status: 'refused',
      problems: ['Input validation error'],
    });
  });

  it('never opens on the input alone, so a late refusal still refuses', async () => {
    const opening = createComparisonOpening({ timeoutMs: 100 });
    const settled = jest.fn();
    void opening.resolve().then(settled);
    opening.toolInput(set);
    await jest.advanceTimersByTimeAsync(60_000);
    expect(settled).not.toHaveBeenCalled();

    opening.toolResult(text({ ok: false, problems: ['too many'] }, true));

    await expect(opening.resolve()).resolves.toEqual({
      status: 'refused',
      problems: ['too many'],
    });
  });

  it('reports a missing set when no input comes', async () => {
    const opening = createComparisonOpening({ timeoutMs: 100 });
    opening.toolResult(accepted);
    jest.advanceTimersByTime(100);

    await expect(opening.resolve()).resolves.toEqual({ status: 'missing' });
  });
});
