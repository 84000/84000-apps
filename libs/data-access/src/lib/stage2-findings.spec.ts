import {
  isFindingsIndexName,
  parseFindingsIndex,
  verdictsFilenameFor,
} from './stage2-findings';

const INDEX = `# Findings index for Toh 345

Some prose before the table | with a pipe.

| Section      | Item | Category    | Confidence | Folio Number | Folio Side | Line | Folio UUID | Anchor | Summary                 |
| ------------ | ---- | ----------- | ---------- | ------------ | ---------- | ---- | ---------- | ------ | ----------------------- |
| Translation  | 1    | Meaning     | high       | 12           | a          | 3    |            |        | Reads "x" as "y"        |
| Translation  | 3    | Style       | low        | 13           | b          |      |            |        | A pipe \\| in a summary  |
| Notes        | 1    |             |            |              |            |      |            | n. 4   | Note cites the wrong ed. |
| Front matter | 2    |             |            |              |            |      |            | p. 4 ¶ 2 | Date is off            |
| Translation  | 3    | Meaning     | high       | 14           | a          |      |            |        | Duplicate row           |
| Glossary     | a    |             |            |              |            |      |            |        | Not a numbered item     |

Text after the table.
`;

describe('parseFindingsIndex', () => {
  it('reads every numbered row of the findings table, trimmed, in order', () => {
    expect(parseFindingsIndex(INDEX)).toEqual([
      {
        section: 'Translation',
        item: 1,
        category: 'Meaning',
        confidence: 'high',
      },
      { section: 'Translation', item: 3, category: 'Style', confidence: 'low' },
      { section: 'Notes', item: 1, category: '', confidence: '' },
      { section: 'Front matter', item: 2, category: '', confidence: '' },
    ]);
  });

  it('finds columns by header name, whatever their order', () => {
    const table = [
      '| item | summary | SECTION |',
      '| --- | --- | --- |',
      '| 7 | x | Bibliography |',
    ].join('\r\n');
    expect(parseFindingsIndex(table)).toEqual([
      { section: 'Bibliography', item: 7, category: '', confidence: '' },
    ]);
  });

  it('is undefined when no table has Section and Item columns', () => {
    expect(parseFindingsIndex('| a | b |\n| - | - |\n| 1 | 2 |')).toBe(
      undefined,
    );
    expect(parseFindingsIndex('')).toBe(undefined);
  });

  it('reads an index with a header and no rows as having no findings', () => {
    expect(parseFindingsIndex('| Section | Item |\n| --- | --- |\n')).toEqual(
      [],
    );
  });
});

describe('findings index names', () => {
  it('pairs an index with its verdicts file, range names included', () => {
    expect(verdictsFilenameFor('toh345_stage2_findings.md')).toBe(
      'toh345_stage2_verdicts.json',
    );
    expect(verdictsFilenameFor('toh773-969_stage2_findings.md')).toBe(
      'toh773-969_stage2_verdicts.json',
    );
  });

  it('recognizes only a named findings index', () => {
    expect(isFindingsIndexName('toh345_stage2_findings.md')).toBe(true);
    expect(isFindingsIndexName('_stage2_findings.md')).toBe(false);
    expect(isFindingsIndexName('toh345_stage2.md')).toBe(false);
  });
});
