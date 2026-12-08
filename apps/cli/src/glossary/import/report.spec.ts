import type { Comparison, RowResult } from './compare';
import { renderReport } from './report';

const result = (over: Partial<RowResult>): RowResult => ({
  row: 2,
  english: 'mind',
  wylie: ['sems'],
  status: 'new',
  reasons: [],
  warnings: [],
  ...over,
});

const comparison = (rows: RowResult[]): Comparison => ({
  rows,
  missing: [],
  summary: {
    rows: rows.length,
    flagged: rows.filter((r) => r.status === 'flagged').length,
    new: rows.filter((r) => r.status === 'new').length,
    update: rows.filter((r) => r.status === 'update').length,
    unchanged: rows.filter((r) => r.status === 'unchanged').length,
    missing: 0,
  },
});

describe('renderReport', () => {
  const report = renderReport(
    comparison([
      result({ row: 2, warnings: ['the Wylie "sems" does not spell it'] }),
      result({
        row: 3,
        status: 'flagged',
        english: 'x',
        reasons: ['no Tibetan'],
      }),
      result({ row: 4, status: 'unchanged', warnings: ['an old warning'] }),
      result({ row: 5, status: 'unchanged', authorityDefinition: true }),
    ]),
    'Toh 1',
  );

  it('puts flagged rows before any count', () => {
    expect(report.indexOf('Row 3')).toBeLessThan(report.indexOf('## Counts'));
    expect(report.slice(0, report.indexOf('Row 3'))).not.toMatch(/unchanged/i);
  });

  it('shows a written row’s warnings beside it, and the others at the end', () => {
    expect(report).toContain(
      '- Row 2: mind · *sems* — **warning**: the Wylie "sems" does not spell it',
    );
    expect(report).toContain('## Other warnings (1 rows)');
    expect(report).toContain('- Row 4: mind · *sems* — an old warning');
  });

  it('counts the entries that keep their authority’s definition in one line', () => {
    expect(report).toContain(
      "1 matched entries show their authority's definition (rend `overrideWithStandard`), so the table's definitions are not written to them.",
    );
  });
});
