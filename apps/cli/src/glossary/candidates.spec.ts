import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run as eft } from '../cli';

/** Run eft in-process. */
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

const DISCIPLE = 'a0000000-0000-4000-8000-000000000001';
const NAGA = 'a0000000-0000-4000-8000-000000000002';
const MIND = 'a0000000-0000-4000-8000-000000000003';
const STAFF = 'a0000000-0000-4000-8000-000000000004';
const FIELD = 'a0000000-0000-4000-8000-000000000005';
const VAJRA = 'a0000000-0000-4000-8000-000000000006';
const VAJRIN = 'a0000000-0000-4000-8000-000000000007';
const PALE = 'a0000000-0000-4000-8000-000000000008';
const HOLDER = 'a0000000-0000-4000-8000-000000000009';
const NAMELESS = 'a0000000-0000-4000-8000-000000000010';
const LORD = 'a0000000-0000-4000-8000-000000000011';
const GUARD = 'a0000000-0000-4000-8000-000000000012';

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
    definition: '<p>The Buddha&#8217;s attendant.</p><p>He served him.</p>',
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
    sanskrit: 'daṇ\u00adḍa',
  },
  {
    authority: FIELD,
    work: 'w4',
    toh: '5',
    english: 'buddha field',
    wylie: 'sangs rgyas kyi zhing',
    sanskrit: 'buddha\u00adkṣetra (Attested Source)',
  },
  {
    authority: VAJRA,
    work: 'w1',
    toh: '1',
    english: 'vajra',
    wylie: 'rdo rje',
    sanskrit: 'vajra',
  },
  ...['w1', 'w2', 'w3'].map((work) => ({
    authority: VAJRIN,
    work,
    toh: work.slice(1),
    english: 'Vajra Holder',
    wylie: 'rdo rje',
    sanskrit: 'vajrin',
  })),
  {
    authority: PALE,
    work: 'w2',
    toh: '2',
    english: 'pale body',
    wylie: 'lus skya',
  },
  {
    authority: HOLDER,
    work: 'w1',
    toh: '1',
    english: 'Vajradhara',
    wylie: "rdo rje 'dzin",
    sanskrit: 'vajradhara',
  },
  { authority: NAMELESS, work: 'w2', toh: '2', english: 'Vajra Holder' },
  {
    authority: GUARD,
    work: 'w2',
    toh: '2',
    english: 'Protector',
    wylie: 'mgon po',
  },
  {
    authority: LORD,
    work: 'w3',
    toh: '4',
    english: 'protector',
    wylie: 'gtso bo',
  },
];

const authorities = [
  [DISCIPLE, 'ānanda', 'Sa-Ltn', '<p>Disciple of the Buddha.</p>'],
  [NAGA, 'ānanda', 'Sa-Ltn', ''],
  [MIND, 'citta', 'Sa-Ltn', ''],
  [STAFF, 'daṇḍa', 'Sa-Ltn', ''],
  [FIELD, 'buddhakṣetra', 'Sa-Ltn', ''],
  [VAJRA, 'vajra', 'Sa-Ltn', ''],
  [VAJRIN, 'vajrin', 'Sa-Ltn', ''],
  [PALE, 'lus skya', 'Bo-Ltn', ''],
  [HOLDER, 'vajradhara', 'Sa-Ltn', ''],
  [NAMELESS, 'Vajra Holder', 'en', ''],
  [LORD, 'nātha', 'Sa-Ltn', ''],
  [GUARD, 'mgon po', 'Bo-Ltn', ''],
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
  const proc = call([
    'glossary',
    'candidates',
    lib,
    input,
    out,
    '--work',
    TARGET,
    ...extra,
  ]);
  return {
    proc,
    results: (): Result[] =>
      JSON.parse(readFileSync(join(out, 'candidates.json'), 'utf8')),
    summary: () => JSON.parse(readFileSync(join(out, 'summary.json'), 'utf8')),
  };
};

describe('eft glossary candidates', () => {
  it('gives one result per entry, in input order, with the counts', () => {
    const r = run([
      { id: 1, names: [en('mind'), bo('sems'), sa('citta')] },
      { id: 2, names: [en('Ānanda'), bo("kun dga' bo"), sa('ānanda')] },
      { id: 3, names: [en('lotus'), bo('pad ma'), sa('padma')] },
    ]);
    expect(r.proc.status).toBe(0);
    expect(JSON.parse(r.proc.stdout)).toEqual(r.summary());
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
      'The Buddha’s attendant. He served him.',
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
    const proc = call([
      'glossary',
      'candidates',
      lib,
      input,
      join(root, 'all'),
    ]);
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

  it('matches Sanskrit stored with an attestation note, soft hyphen and no space', () => {
    const [x] = run([
      {
        id: 'f',
        names: [en('field'), bo('sangs rgyas kyi zhing'), sa('buddha kṣetra')],
      },
    ]).results();
    expect(x.status).toBe('single');
    expect(x.candidates[0].authority).toBe(FIELD);
  });

  it('puts a strong candidate before a partial one that more works use', () => {
    const [x] = run([
      { id: 'v', names: [en('vajra'), bo('rdo rje'), sa('vajra')] },
    ]).results();
    expect(x.status).toBe('several');
    expect(x.candidates.map((c) => [c.authority, c.strength, c.works])).toEqual(
      [
        [VAJRA, 'strong', 1],
        [VAJRIN, 'partial', 3],
      ],
    );
  });

  it('is single on Tibetan alone when the entry has no Sanskrit, and warns', () => {
    const [x] = run([
      { id: 'p', names: [en('pale'), bo('lus skya')] },
    ]).results();
    expect(x.status).toBe('single');
    expect(x.candidates[0].authority).toBe(PALE);
    expect(x.warnings).toContain('no-sanskrit: matched on Tibetan alone');
  });

  it('keeps a same-named rival with no Tibetan or Sanskrit name', () => {
    const [x] = run([
      {
        id: 'r',
        names: [en('vajra holder'), bo("rdo rje 'dzin"), sa('vajradhara')],
      },
    ]).results();
    expect(x.status).toBe('several');
    expect(x.candidates.map((c) => [c.authority, c.strength])).toEqual([
      [HOLDER, 'strong'],
      [NAMELESS, 'partial'],
    ]);
  });

  it('keeps an English rival whose source names are in another language', () => {
    const [x] = run([
      { id: 'q', names: [en('protector'), sa('nātha')] },
    ]).results();
    expect(x.status).toBe('several');
    expect(x.candidates.map((c) => c.authority)).toEqual([LORD, GUARD]);
  });

  it("matches an authority's headword where no entry gives that name", () => {
    const [x] = run([
      { id: 'h', names: [en('lord'), bo('gtso bo'), sa('nātha')] },
    ]).results();
    expect(x.status).toBe('single');
    expect(x.candidates[0].authority).toBe(LORD);
  });

  it('converts Tibetan script to Wylie and matches it', () => {
    const [x] = run([
      {
        id: 't',
        names: [en('x'), { language: 'bo', content: 'སེམས།' }, sa('citta')],
      },
    ]).results();
    expect(x.tibetan).toEqual(['sems']);
    expect(x.status).toBe('single');
    expect(x.candidates[0].authority).toBe(MIND);
  });

  it('folds Wylie case and keeps paragraphs apart in definitions', () => {
    const [x] = run([
      { id: 'k', names: [en('Ananda'), bo('KUN DGA’ BO'), sa('ānanda')] },
    ]).results();
    expect(x.candidates.map((c) => c.authority)).toEqual([DISCIPLE, NAGA]);
    expect(x.candidates[0].definitions.map((d) => d.text)).toContain(
      'The Buddha’s attendant. He served him.',
    );
  });

  it('keeps Wylie names apart that differ only in a digit', () => {
    const [x] = run([
      { id: 'd', names: [en('mind'), bo('sems 2'), sa('citta')] },
    ]).results();
    expect(x.candidates[0]).toMatchObject({
      authority: MIND,
      strength: 'partial',
    });
  });

  it('warns when Tibetan script reads ambiguously', () => {
    const [x] = run([
      { id: 'a', names: [en('x'), { language: 'bo', content: 'ཀཨི' }] },
    ]).results();
    expect(x.warnings.some((w) => w.startsWith('tibetan-script: '))).toBe(true);
    expect(x.tibetan).toEqual([]);
  });

  it('refuses an empty --work', () => {
    const input = join(root, 'entries.json');
    writeFileSync(input, JSON.stringify([{ id: 1, names: [en('mind')] }]));
    const proc = call([
      'glossary',
      'candidates',
      lib,
      input,
      join(root, 'out'),
      '--work',
      '',
    ]);
    expect(proc.status).toBe(1);
    expect(proc.stderr).toContain('--work needs a value');
  });

  it('refuses --work without a value', () => {
    const input = join(root, 'entries.json');
    writeFileSync(input, JSON.stringify([{ id: 1, names: [en('mind')] }]));
    const proc = call([
      'glossary',
      'candidates',
      lib,
      input,
      join(root, 'out'),
      '--work',
    ]);
    expect(proc.status).toBe(1);
    expect(proc.stderr).toContain('--work needs a value');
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
