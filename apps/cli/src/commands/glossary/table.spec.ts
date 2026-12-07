import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run as eft } from '../../cli';

const call = (args: string[]) => {
  let stdout = '';
  let stderr = '';
  const status = eft(args, {
    stdout: (t) => (stdout += t),
    stderr: (t) => (stderr += t),
    now: () => 0,
  });
  return { status, stdout, stderr };
};

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'glossary-table-command-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('eft glossary table', () => {
  it('writes the table and a proposed mapping, and prints the mapping', () => {
    writeFileSync(
      join(dir, 'g.csv'),
      'Tibetan,Wylie,English,Remarks\nསེམས།,sems,mind,ok\n',
    );
    const { status, stdout } = call([
      'glossary',
      'table',
      join(dir, 'g.csv'),
      join(dir, 'out'),
    ]);
    expect(status).toBe(0);
    const shown = JSON.parse(stdout);
    expect(shown).toMatchObject({ chosen: 1, headerRow: 1, rows: 1 });
    expect(
      shown.columns.map((c: { header: string; field: string | null }) => [
        c.header,
        c.field,
      ]),
    ).toEqual([
      ['Tibetan', 'tibetan'],
      ['Wylie', 'wylie'],
      ['English', 'english'],
      ['Remarks', null],
    ]);
    const table = JSON.parse(
      readFileSync(join(dir, 'out', 'table.json'), 'utf8'),
    );
    expect(table.rows).toEqual([
      { row: 2, cells: ['སེམས།', 'sems', 'mind', 'ok'] },
    ]);
    const mapping = JSON.parse(
      readFileSync(join(dir, 'out', 'mapping.json'), 'utf8'),
    );
    expect(mapping.columns).toEqual(shown.columns);
  });

  it('fails with the usage when arguments are missing', () => {
    const { status, stderr } = call(['glossary', 'table']);
    expect(status).toBe(1);
    expect(stderr).toMatch(/missing arguments/);
  });
});
