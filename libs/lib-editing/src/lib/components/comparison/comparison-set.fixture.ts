import type {
  ComparisonItem,
  ComparisonSet,
  FolioSource,
} from './comparison-set';

/** Test fixtures for the comparison view specs. */
export const columns = [
  { id: 'bo', label: 'Tibetan' },
  { id: 'en', label: 'English' },
];

export const item = (n: number, extra: Partial<ComparisonItem> = {}) => ({
  id: `i${n}`,
  label: `F.${n}.a`,
  cells: {
    bo: { text: `བོད་ཡིག ${n}` },
    en: {
      options: [
        { id: 'a', label: 'Literal', text: `English ${n}` },
        { id: 'b', label: 'Free', text: `Other ${n}`, note: 'looser' },
      ],
    },
  },
  ...extra,
});

export const set = (
  count: number,
  extra: Partial<ComparisonSet> = {},
): ComparisonSet => ({
  columns,
  items: Array.from({ length: count }, (_, i) => item(i + 1)),
  ...extra,
});

export const noFolios: FolioSource = {
  loadFolios: jest.fn(async () => {
    throw new Error('not expected');
  }),
};
