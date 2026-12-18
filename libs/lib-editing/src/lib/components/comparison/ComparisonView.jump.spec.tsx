import { fireEvent, render, screen } from '@testing-library/react';
import type { ComparisonPagerProps } from './ComparisonPager';
import type { ComparisonSet, FolioSource } from './comparison-set';
import { ComparisonView } from './ComparisonView';

// The jump list is a Radix Select, which jsdom cannot open; jump directly.
jest.mock('./ComparisonPager', () => ({
  ComparisonPager: ({ onJump }: ComparisonPagerProps) => (
    <button onClick={() => onJump(13)}>Jump to 13</button>
  ),
}));

const set: ComparisonSet = {
  columns: [{ id: 'en', label: 'English' }],
  items: Array.from({ length: 15 }, (_, i) => ({
    id: `i${i + 1}`,
    cells: { en: { text: `English ${i + 1}` } },
  })),
};
const noFolios: FolioSource = { loadFolios: jest.fn() };

it('turns to the page of the item jumped to and scrolls to it, even when it is already shown', () => {
  const scrolled: string[] = [];
  Element.prototype.scrollIntoView = jest.fn(function (this: Element) {
    scrolled.push(this.id);
  });
  render(
    <ComparisonView onSend={jest.fn()} set={set} folioSource={noFolios} />,
  );

  fireEvent.click(screen.getByRole('button', { name: 'Jump to 13' }));
  expect(screen.getByRole('article', { name: 'Item 13' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Jump to 13' }));

  expect(scrolled).toEqual(['item-13', 'item-13']);
});
