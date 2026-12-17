import { render, screen, within } from '@testing-library/react';
import type { ComparisonItem, FolioReference } from './comparison-set';
import { ComparisonView } from './ComparisonView';
import { noFolios } from './comparison-set.fixture';

const columns = [
  { id: 'a', label: 'Before' },
  { id: 'b', label: 'After' },
];
const item = (n: number, cells: ComparisonItem['cells']) => ({
  id: `i${n}`,
  cells,
});
const cellOf = (position: number, column: string) =>
  within(screen.getByRole('article', { name: `Item ${position}` })).getByRole(
    'group',
    { name: column },
  );
const texts = (element: HTMLElement, selector: string) =>
  [...element.querySelectorAll(selector)].map((found) => found.textContent);

describe('ComparisonView differences', () => {
  it('marks what was removed in the first column and added in the second', () => {
    render(
      <ComparisonView
        onSend={jest.fn()}
        set={{
          columns,
          diff: ['a', 'b'],
          items: [
            item(1, {
              a: { text: 'the quick brown fox' },
              b: { text: 'the quick red fox' },
            }),
          ],
        }}
        folioSource={noFolios}
      />,
    );

    const before = cellOf(1, 'Before');
    const after = cellOf(1, 'After');
    expect(texts(before, 'del')).toEqual(['brown']);
    expect(texts(before, 'ins')).toEqual([]);
    expect(texts(after, 'ins')).toEqual(['red']);
    expect(texts(after, 'del')).toEqual([]);
    expect(before.querySelector('del')?.className).toMatch(/line-through/);
    expect(after.querySelector('ins')?.className).toMatch(/underline/);
    expect(screen.queryByText('Identical')).toBeNull();
  });

  it('says an item is identical when only spaces differ, marking nothing', () => {
    render(
      <ComparisonView
        onSend={jest.fn()}
        set={{
          columns,
          diff: ['a', 'b'],
          items: [
            item(1, { a: { text: 'one  two' }, b: { text: 'one\ntwo' } }),
          ],
        }}
        folioSource={noFolios}
      />,
    );

    expect(
      within(screen.getByRole('article', { name: 'Item 1' })).getByText(
        'Identical',
      ),
    ).toBeTruthy();
    expect(document.querySelector('del, ins')).toBeNull();
  });

  it('compares text loaded from a folio, but not options, missing cells or unresolved folios', async () => {
    const found: FolioReference = { toh: 'toh1', folio: 1, side: 'a' };
    const missing: FolioReference = { toh: 'toh1', folio: 9, side: 'a' };
    render(
      <ComparisonView
        onSend={jest.fn()}
        set={{
          columns,
          diff: ['b', 'a'],
          items: [
            item(1, { a: { folio: found }, b: { text: 'ཀ་ཁ་ག' } }),
            item(2, { a: { folio: missing }, b: { text: 'x' } }),
            item(3, { b: { text: 'x' } }),
            item(4, {
              a: {
                options: [
                  { id: 'o1', text: 'x' },
                  { id: 'o2', text: 'y' },
                ],
              },
              b: { text: 'x' },
            }),
          ],
        }}
        folioSource={{
          loadFolios: async (refs) =>
            refs.map((ref) =>
              ref.folio === 1
                ? { found: true, tibetan: 'ཀ་ཁ་ང' }
                : { found: false },
            ),
        }}
      />,
    );

    await screen.findByText('Source not found:', { exact: false });
    expect(texts(cellOf(1, 'After'), 'del')).toEqual(['ག']);
    expect(texts(cellOf(1, 'Before'), 'ins')).toEqual(['ང']);
    for (const position of [2, 3, 4]) {
      const article = screen.getByRole('article', { name: `Item ${position}` });
      expect(article.querySelector('del, ins')).toBeNull();
      expect(within(article).queryByText('Identical')).toBeNull();
    }
  });

  it('marks nothing when the set names no diff', () => {
    render(
      <ComparisonView
        onSend={jest.fn()}
        set={{
          columns,
          items: [item(1, { a: { text: 'one' }, b: { text: 'two' } })],
        }}
        folioSource={noFolios}
      />,
    );
    expect(document.querySelector('del, ins')).toBeNull();
  });
});
