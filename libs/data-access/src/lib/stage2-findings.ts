/**
 * The Stage 2 findings index (`toh345_stage2_findings.md`): one markdown table
 * with a row per review entry. Its format is set by the editorial-review
 * policy, not here, so the parser is tolerant: columns are found by header
 * name, cells are trimmed, and a row is a finding only when its Item is a
 * positive integer.
 */

export const FINDINGS_INDEX_SUFFIX = '_stage2_findings.md';
export const VERDICTS_FILE_SUFFIX = '_stage2_verdicts.json';

/** Whether a filename names a Stage 2 findings index. */
export const isFindingsIndexName = (filename: string) =>
  filename.length > FINDINGS_INDEX_SUFFIX.length &&
  filename.endsWith(FINDINGS_INDEX_SUFFIX) &&
  !filename.includes('/');

/** Whether a filename names a Stage 2 verdicts file. */
export const isVerdictsFileName = (filename: string) =>
  filename.endsWith(VERDICTS_FILE_SUFFIX);

/** `toh345_stage2_findings.md` → `toh345_stage2_verdicts.json`. */
export const verdictsFilenameFor = (findingsIndex: string) =>
  `${findingsIndex.slice(0, -FINDINGS_INDEX_SUFFIX.length)}${VERDICTS_FILE_SUFFIX}`;

/** One row of a findings index, as the index has it. */
export type Stage2Finding = {
  section: string;
  item: number;
  category: string;
  confidence: string;
};

/** Splits a table row on pipes that are not escaped, dropping the outer edges. */
const cellsOf = (line: string) => {
  const cells = line
    .trim()
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim());
  if (cells[0] === '') cells.shift();
  if (cells[cells.length - 1] === '') cells.pop();
  return cells;
};

const isTableLine = (line: string) => line.trim().startsWith('|');
const isSeparator = (cells: string[]) =>
  cells.length > 0 && cells.every((cell) => /^:?-+:?$/.test(cell));

/**
 * The findings in an index, in its order. Reads the first table whose header
 * has both a Section and an Item column; a second row for the same section and
 * item is ignored. Returns `undefined` when there is no such table.
 */
export const parseFindingsIndex = (
  content: string,
): Stage2Finding[] | undefined => {
  const lines = content.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    if (!isTableLine(lines[i])) continue;
    const header = cellsOf(lines[i]).map((cell) => cell.toLowerCase());
    const column = (name: string) => header.indexOf(name);
    const section = column('section');
    const item = column('item');
    if (section === -1 || item === -1) continue;
    const category = column('category');
    const confidence = column('confidence');

    const findings: Stage2Finding[] = [];
    const seen = new Set<string>();
    for (let j = i + 1; j < lines.length && isTableLine(lines[j]); j++) {
      const cells = cellsOf(lines[j]);
      if (isSeparator(cells)) continue;
      const itemCell = cells[item] ?? '';
      const sectionCell = cells[section] ?? '';
      if (!/^\d+$/.test(itemCell) || !sectionCell) continue;
      const number = Number(itemCell);
      const key = `${sectionCell.toLowerCase()}\u0000${number}`;
      if (number < 1 || seen.has(key)) continue;
      seen.add(key);
      findings.push({
        section: sectionCell,
        item: number,
        category: category === -1 ? '' : (cells[category] ?? ''),
        confidence: confidence === -1 ? '' : (cells[confidence] ?? ''),
      });
    }
    return findings;
  }

  return undefined;
};
