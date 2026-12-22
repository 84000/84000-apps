import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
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

const WORK = 'w0000000-0000-4000-8000-000000000001';
const AUTH = 'a0000000-0000-4000-8000-00000000000a';

let dir: string;
const at = (...p: string[]) => join(dir, ...p);
const json = (...p: string[]) => JSON.parse(readFileSync(at(...p), 'utf8'));

const snapshot = (entries: object[], manifest: object = {}) => {
  mkdirSync(at('snap', 'raw'), { recursive: true });
  writeFileSync(
    at('snap', 'manifest.json'),
    JSON.stringify({
      formatVersion: 3,
      source: 'draft',
      workUuid: WORK,
      ...manifest,
    }),
  );
  writeFileSync(
    at('snap', 'raw', 'glossary.jsonl'),
    entries.map((e) => `${JSON.stringify(e)}\n`).join(''),
  );
};

const MIND = {
  uuid: 'e0000000-0000-4000-8000-000000000001',
  workUuid: WORK,
  authorityUuid: AUTH,
  definition: '<p>The mind.</p>',
  definitionRend: 'incompatibleWithStandard',
  glossMode: 'marked',
  anchor: 'g-e0000000',
  names: [
    {
      glossaryUuid: 'n1',
      nameUuid: 'm1',
      language: 'en',
      content: 'mind',
      contentTransformed: null,
      termType: 'translationMain',
      attestation: null,
    },
    {
      glossaryUuid: 'n2',
      nameUuid: 'm2',
      language: 'Bo-Ltn',
      content: 'sems',
      contentTransformed: 'སེམས།',
      termType: null,
      attestation: 'attestedSource',
    },
  ],
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'glossary-import-'));
  writeFileSync(
    at('table.csv'),
    [
      'Tibetan,Wylie,Sanskrit,English,Definition,Remarks',
      'སེམས།,sems (AS),citta (SU),mind,The mind.,keep',
      'རྒྱལ་པོ།,rgyal po,rāja,king,A ruler.,',
      ',,,no tibetan,,',
    ].join('\n'),
  );
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('eft glossary table, compare and import-ops', () => {
  it('proposes a mapping, classifies the rows and writes batched ops', () => {
    snapshot([MIND]);
    const table = call(['glossary', 'table', at('table.csv'), at('t')]);
    expect(table.status).toBe(0);
    const shown = JSON.parse(table.stdout);
    expect(shown.rows).toBe(3);
    expect(shown.columns.map((c: { field: string }) => c.field)).toEqual([
      'tibetan',
      'wylie',
      'sanskrit',
      'english',
      'definition',
      null,
    ]);

    const compare = call(['glossary', 'compare', at('t'), at('snap'), at('c')]);
    expect(compare.stderr).toBe('');
    expect(JSON.parse(compare.stdout)).toEqual({
      rows: 3,
      flagged: 1,
      new: 1,
      update: 1,
      unchanged: 0,
      missing: 0,
    });
    const comparison = json('c', 'comparison.json');
    expect(comparison.workUuid).toBe(WORK);
    expect(comparison.unmapped).toEqual(['Remarks']);
    expect(json('c', 'new-entries.json')).toEqual([
      {
        id: 3,
        names: [
          { language: 'en', content: 'king', termType: 'translationMain' },
          {
            language: 'Bo-Ltn',
            content: 'rgyal po',
            contentTransformed: 'རྒྱལ་པོ།',
          },
          { language: 'Sa-Ltn', content: 'rāja' },
        ],
        definition: '<p>A ruler.</p>',
      },
    ]);
    const report = readFileSync(at('c', 'report.md'), 'utf8');
    expect(report.indexOf('## Flagged rows (1)')).toBeLessThan(
      report.indexOf('## Counts'),
    );
    expect(report).toContain('- Row 4: no tibetan — no Tibetan');
    expect(report).toContain(
      'new entries get the defaults: matching mode `match`, and rend `incompatibleWithStandard`',
    );
    expect(report).toContain(
      'each entry keeps its matching mode and definition rend',
    );

    writeFileSync(at('decisions.json'), JSON.stringify({ 3: AUTH }));
    // a batch left by an earlier run is removed
    mkdirSync(at('o'), { recursive: true });
    writeFileSync(at('o', 'ops-009.json'), '{}');
    const ops = call([
      'glossary',
      'import-ops',
      at('c'),
      at('o'),
      '--decisions',
      at('decisions.json'),
    ]);
    expect(JSON.parse(ops.stdout)).toEqual({
      batches: 1,
      ops: 2,
      undecided: 0,
      skipped: 0,
      marked: 1,
      oversized: 0,
    });
    expect(readdirSync(at('o')).sort()).toEqual(['ops-001.json', 'plan.json']);
    const batch = json('o', 'ops-001.json');
    expect(batch.workUuid).toBe(WORK);
    expect(batch.rows).toEqual([2, 3]);
    expect(batch.ops.map((o: { op: string }) => o.op)).toEqual([
      'patch-glossary-entry',
      'upsert-glossary-entry',
    ]);
    expect(batch.ops[0].expect.authority).toBe(AUTH);
    expect(
      batch.ops[0].set.names.map((n: { content: string }) => n.content),
    ).toEqual(['mind', 'sems', 'citta']);
    expect(
      json('o', 'plan.json').marked.map((m: { uuid: string }) => m.uuid),
    ).toEqual([MIND.uuid]);
  });

  it('reads a mapping the editor corrected', () => {
    snapshot([]);
    call(['glossary', 'table', at('table.csv'), at('t')]);
    const mapping = json('t', 'mapping.json');
    mapping.columns[2].field = null;
    writeFileSync(at('fixed.json'), JSON.stringify(mapping));
    call([
      'glossary',
      'compare',
      at('t'),
      at('snap'),
      at('c'),
      '--mapping',
      at('fixed.json'),
    ]);
    const created = json('c', 'new-entries.json');
    expect(
      created.flatMap((e: { names: { language: string }[] }) =>
        e.names.map((n) => n.language),
      ),
    ).not.toContain('Sa-Ltn');
    expect(json('c', 'comparison.json').unmapped).toEqual([
      'Sanskrit',
      'Remarks',
    ]);
  });

  it('refuses a mapping without English, and a published snapshot', () => {
    snapshot([]);
    call(['glossary', 'table', at('table.csv'), at('t')]);
    const mapping = json('t', 'mapping.json');
    mapping.columns[3].field = null;
    writeFileSync(at('t', 'mapping.json'), JSON.stringify(mapping));
    const bad = call(['glossary', 'compare', at('t'), at('snap'), at('c')]);
    expect(bad.status).toBe(1);
    expect(bad.stderr).toMatch(/No column maps to english/);

    snapshot([], { source: 'published' });
    mapping.columns[3].field = 'english';
    writeFileSync(at('t', 'mapping.json'), JSON.stringify(mapping));
    const published = call([
      'glossary',
      'compare',
      at('t'),
      at('snap'),
      at('c'),
    ]);
    expect(published.status).toBe(1);
    expect(published.stderr).toMatch(/published snapshot/);
  });
});
