import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const SCRIPT = resolve(
  __dirname,
  '../../../reference/glossary-authorities/authority-candidates.mjs',
);

const DISCIPLE = 'a0000000-0000-4000-8000-000000000001';
const NAGA = 'a0000000-0000-4000-8000-000000000002';
const MIND = 'a0000000-0000-4000-8000-000000000003';
const STAFF = 'a0000000-0000-4000-8000-000000000004';

const TARGET = 'w0000000-target';

type Row = {
  authority: string;
  work: string;
  toh: string;
  english: string;
  wylie?: string;
  sanskrit?: string;
  alternatives?: string;
  definition?: string;
};

const rows: Row[] = [
  {
    authority: DISCIPLE,
    work: 'w1',
    toh: '1',
    english: 'Ānanda',
    wylie: 'kun dga’ bo',
    sanskrit: 'ānanda (Attested Source)',
    definition: '<p class="definition">A major śrāvaka disciple.</p>',
  },
  {
    authority: DISCIPLE,
    work: 'w2',
    toh: '2,3',
    english: 'Ānanda',
    wylie: 'kun dga’ bo',
    sanskrit: 'ānanda',
    definition: '<p>The Buddha’s attendant.</p>',
  },
  {
    authority: NAGA,
    work: 'w3',
    toh: '4',
    english: 'Ānanda',
    wylie: 'kun dga’ bo',
    sanskrit: 'ānanda',
    definition: '<p>A nāga king.</p>',
  },
  {
    authority: MIND,
    work: 'w1',
    toh: '1',
    english: 'mind',
    alternatives: 'thought',
    wylie: 'sems, yid',
    sanskrit: 'citta',
  },
  {
    authority: STAFF,
    work: TARGET,
    toh: '9',
    english: 'staff',
    wylie: '’khar ba',
    sanskrit: 'daṇ­ḍa',
  },
];

const authorities = [
  [DISCIPLE, 'ānanda', 'Sa-Ltn', '<p>Disciple of the Buddha.</p>'],
  [NAGA, 'ānanda', 'Sa-Ltn', ''],
  [MIND, 'citta', 'Sa-Ltn', ''],
  [STAFF, 'daṇḍa', 'Sa-Ltn', ''],
];

type Entry = {
  id: string | number;
  names: { language: string; content: string }[];
  definition?: string;
};

type Candidate = {
  authority: string;
  headword: string | null;
  standardDefinition: string | null;
  strength: 'strong' | 'partial';
  works: number;
  tohs: string[];
  definitions: { toh: string | null; text: string }[];
};

type Result = {
  id: string;
  status: 'single' | 'several' | 'partial' | 'none';
  candidates: Candidate[];
  newAuthority: { headword: string | null; headwordLanguage: string };
  warnings: string[];
};

const en = (content: string) => ({ language: 'en', content });
const bo = (content: string) => ({ language: 'Bo-Ltn', content });
const sa = (content: string) => ({ language: 'Sa-Ltn', content });

let root: string;
let lib: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'authority-candidates-'));
  lib = join(root, 'library');
  mkdirSync(lib);
  const header =
    'uuid\tauthority\twork\ttoh\tenglish\talternatives\twylie\tsanskrit\tchinese\tpali\tdefinition';
  writeFileSync(
    join(lib, 'entries.tsv'),
    [
      header,
      ...rows.map((r, i) =>
        [
          `g${i}`,
          r.authority,
          r.work,
          r.toh,
          r.english,
          r.alternatives ?? '',
          r.wylie ?? '',
          r.sanskrit ?? '',
          '',
          '',
          r.definition ?? '',
        ].join('\t'),
      ),
    ].join('\n') + '\n',
  );
  writeFileSync(
    join(lib, 'authorities.tsv'),
    [
      'uuid\theadword\theadword_language\tdefinition',
      ...authorities.map((a) => a.join('\t')),
    ].join('\n') + '\n',
  );
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

const run = (entries: Entry[], ...extra: string[]) => {
  const input = join(root, 'entries.json');
  const out = join(root, 'out');
  writeFileSync(input, JSON.stringify(entries));
  const proc = spawnSync(
    'node',
    [SCRIPT, lib, input, out, '--work', TARGET, ...extra],
    { encoding: 'utf8' },
  );
  return {
    proc,
    results: (): Result[] =>
      JSON.parse(readFileSync(join(out, 'candidates.json'), 'utf8')),
    summary: () => JSON.parse(readFileSync(join(out, 'summary.json'), 'utf8')),
  };
};

describe('authority-candidates.mjs', () => {
  it('gives one result per entry, in input order, with the counts', () => {
    const r = run([
      { id: 1, names: [en('mind'), bo('sems'), sa('citta')] },
      { id: 2, names: [en('Ānanda'), bo("kun dga' bo"), sa('ānanda')] },
      { id: 3, names: [en('lotus'), bo('pad ma'), sa('padma')] },
    ]);
    expect(r.proc.status).toBe(0);
    expect(r.results().map((x) => [x.id, x.status])).toEqual([
      [1, 'single'],
      [2, 'several'],
      [3, 'none'],
    ]);
    expect(r.summary()).toEqual({
      entries: 3,
      single: 1,
      several: 1,
      partial: 0,
      none: 1,
    });
  });

  it('describes a single match with its headword, definition and works', () => {
    const [mind] = run([
      { id: 'm', names: [en('thought'), bo('yid'), sa('Citta')] },
    ]).results();
    expect(mind.status).toBe('single');
    expect(mind.candidates).toHaveLength(1);
    expect(mind.candidates[0]).toMatchObject({
      authority: MIND,
      headword: 'citta',
      strength: 'strong',
      works: 1,
      tohs: ['1'],
    });
  });

  it('lists every same-named authority, the most used first, with their definitions', () => {
    const [ananda] = run([
      { id: 'a', names: [en('Ananda'), bo('kun dga’ bo/'), sa('ānanda')] },
    ]).results();
    expect(ananda.status).toBe('several');
    expect(ananda.candidates.map((c) => c.authority)).toEqual([DISCIPLE, NAGA]);
    const [disciple, naga] = ananda.candidates;
    expect(disciple.works).toBe(2);
    expect(disciple.tohs).toEqual(['1', '2']);
    expect(disciple.standardDefinition).toBe('Disciple of the Buddha.');
    expect(disciple.definitions.map((d) => d.text)).toEqual([
      'A major śrāvaka disciple.',
      'The Buddha’s attendant.',
    ]);
    expect(naga.standardDefinition).toBeNull();
    expect(naga.definitions).toEqual([{ toh: '4', text: 'A nāga king.' }]);
  });

  it('is partial when only some names agree', () => {
    const [x] = run([
      { id: 'x', names: [en('mind'), bo('sems'), sa('manas')] },
    ]).results();
    expect(x.status).toBe('partial');
    expect(x.candidates[0]).toMatchObject({
      authority: MIND,
      strength: 'partial',
    });
  });

  it('is partial on an English-only match, never single', () => {
    const [x] = run([
      { id: 'x', names: [en('The Mind'), bo('blo'), sa('buddhi')] },
    ]).results();
    expect(x.status).toBe('partial');
    expect(x.candidates.map((c) => c.authority)).toEqual([MIND]);
  });

  it('leaves out the target work, so an authority only it uses is no candidate', () => {
    const entries = [
      { id: 's', names: [en('staff'), bo('’khar ba'), sa('daṇḍa')] },
    ];
    const [excluded] = run(entries).results();
    expect(excluded.status).toBe('none');
    expect(excluded.newAuthority).toEqual({
      headword: 'daṇḍa',
      headwordLanguage: 'Sa-Ltn',
    });

    const input = join(root, 'entries.json');
    const proc = spawnSync('node', [SCRIPT, lib, input, join(root, 'all')], {
      encoding: 'utf8',
    });
    expect(proc.status).toBe(0);
    const [included] = JSON.parse(
      readFileSync(join(root, 'all', 'candidates.json'), 'utf8'),
    );
    expect(included.status).toBe('single');
    expect(included.candidates[0].authority).toBe(STAFF);
  });

  it('proposes a Wylie headword without Sanskrit, and warns', () => {
    const [x] = run([{ id: 'x', names: [en('lamp'), bo('mar me')] }]).results();
    expect(x.status).toBe('none');
    expect(x.newAuthority).toEqual({
      headword: 'mar me',
      headwordLanguage: 'Bo-Ltn',
    });
    expect(x.warnings).toContain('no-sanskrit: matched on Tibetan alone');
  });

  it('refuses entries without unique ids', () => {
    const r = run([
      { id: 1, names: [en('a')] },
      { id: 1, names: [en('b')] },
    ]);
    expect(r.proc.status).not.toBe(0);
    expect(r.proc.stderr).toContain('unique id');
  });
});
