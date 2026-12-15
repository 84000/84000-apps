import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findGlossaryInstances } from '@eightyfourthousand/data-access/ops';
import {
  call,
  death,
  find,
  ids,
  lord,
  mind,
  nature,
  p1,
  p2,
  readText,
  writeSnapshot,
  type Term,
} from './fixture';

let root: string;
let snap: string;
const out = (name: string) => join(root, 'scratch', name);

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'glossary-instances-'));
  snap = join(root, 'cache/work/toh1/20261201T1000Z/toh1');
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('eft glossary instances find', () => {
  const terms: Term[] = [
    { ...nature, alternatives: 'the nature, natures' },
    { ...mind, glossMode: 'match' },
    { uuid: 'u-twin', anchor: 'g-twin', english: 'Mind' },
    death,
    lord,
    { uuid: 'u-mar', anchor: 'g-mar', english: 'karma', glossMode: 'marked' },
  ];
  const passages = [
    p1,
    {
      uuid: 'p-uuid-2',
      anchor: 'p-2',
      label: '1.2',
      content:
        'The lord of death came, and minds and na­tures stayed; karma and mind’s death.',
    },
    {
      uuid: 'p-uuid-3',
      anchor: 'p-3',
      label: 'n.1',
      type: 'endnotes',
      content: 'An endnote on the Death of mind, and a foreign mind.',
    },
  ];

  it('writes the candidates and summary the bundled script wrote', () => {
    writeSnapshot(
      snap,
      terms,
      passages,
      ['g-nat\tnature\tp-1\t1.1\t4\t10\tnature\tu1'],
      [
        {
          passage: 'p-3',
          type: 'span',
          start: 44,
          end: 48,
          content: [{ 'text-style': 'foreign' }],
        },
      ],
    );
    const result = call(['find', snap, out('run1'), '--many', '1']);
    expect(result.status).toBe(0);
    expect(readText(out('run1'), 'candidates.jsonl')).toBe(
      [
        '{"id":"p-1:14","passage":"p-uuid-1","label":"1.1","start":14,"end":18,"text":"mind","term":"g-min","form":"mind","flags":["ambiguous"],"alsoMatches":["g-twin"],"context":"The nature of mind is clear."}',
        '{"id":"p-2:4","passage":"p-uuid-2","label":"1.2","start":4,"end":17,"text":"lord of death","term":"g-lor","form":"lord of death","flags":[],"context":"The lord of death came, and minds and natures stayed; karma and mind’s death"}',
        '{"id":"p-2:28","passage":"p-uuid-2","label":"1.2","start":28,"end":33,"text":"minds","term":"g-min","form":"mind","flags":["ambiguous"],"alsoMatches":["g-twin"],"context":"The lord of death came, and minds and natures stayed; karma and mind’s death."}',
        '{"id":"p-2:38","passage":"p-uuid-2","label":"1.2","start":38,"end":46,"text":"na­tures","term":"g-nat","form":"nature","flags":[],"context":"The lord of death came, and minds and natures stayed; karma and mind’s death."}',
        '{"id":"p-2:65","passage":"p-uuid-2","label":"1.2","start":65,"end":69,"text":"mind","term":"g-min","form":"mind","flags":["ambiguous"],"alsoMatches":["g-twin"],"context":"ord of death came, and minds and natures stayed; karma and mind’s death."}',
        '{"id":"p-2:72","passage":"p-uuid-2","label":"1.2","start":72,"end":77,"text":"death","term":"g-dea","form":"death","flags":[],"context":"death came, and minds and natures stayed; karma and mind’s death."}',
        '{"id":"p-3:18","passage":"p-uuid-3","label":"n.1","start":18,"end":23,"text":"Death","term":"g-dea","form":"death","flags":["endnote"],"context":"An endnote on the Death of mind, and a foreign mind."}',
        '{"id":"p-3:27","passage":"p-uuid-3","label":"n.1","start":27,"end":31,"text":"mind","term":"g-min","form":"mind","flags":["ambiguous","endnote"],"alsoMatches":["g-twin"],"context":"An endnote on the Death of mind, and a foreign mind."}',
        '{"id":"p-3:47","passage":"p-uuid-3","label":"n.1","start":47,"end":51,"text":"mind","term":"g-min","form":"mind","flags":["ambiguous","foreign","endnote"],"alsoMatches":["g-twin"],"context":"An endnote on the Death of mind, and a foreign mind."}',
        '',
      ].join('\n'),
    );
    const flagged = { flags: ['common-word', 'many-hits'] };
    expect(JSON.parse(readText(out('run1'), 'summary.json'))).toEqual({
      snapshot: snap,
      terms: 6,
      glossMode: { available: true, marked: 1 },
      rejections: {
        file: join(root, 'cache/work/toh1/glossary-rejections.json'),
        remembered: 0,
        applied: 0,
        lapsed: 0,
      },
      passages: 3,
      candidates: 9,
      ambiguous: 5,
      foreign: 1,
      endnotes: 3,
      flaggedTerms: 3,
      skipped: {
        passageType: 0,
        title: 0,
        annotated: 2,
        sheltered: 0,
        rejected: 0,
        shorter: 1,
        terms: [{ term: 'g-mar', english: 'karma', reason: 'marked' }],
      },
      byTerm: [
        { term: 'g-min', english: 'mind', existing: 0, found: 5, ...flagged },
        { term: 'g-dea', english: 'death', existing: 0, found: 2, ...flagged },
        {
          term: 'g-nat',
          english: 'nature',
          existing: 1,
          found: 1,
          flags: ['common-word'],
        },
        {
          term: 'g-lor',
          english: 'lord of death',
          existing: 0,
          found: 1,
          flags: [],
        },
      ],
    });
    // The summary line drops the per-term counts and adds how many terms had hits.
    expect(JSON.parse(result.stdout)).toMatchObject({
      candidates: 9,
      termsFound: 4,
    });
    expect(result.stdout).not.toContain('byTerm');
  });

  it('flags a term with more hits than --many', () => {
    writeSnapshot(snap, [nature, mind], [p1]);
    const flags = (many: string) =>
      JSON.parse(
        readText(
          find(snap, out(`many${many}`), '--many', many).out,
          'summary.json',
        ),
      ).byTerm.map((t: { flags: string[] }) => t.flags);
    expect(flags('0')).toEqual([
      ['common-word', 'many-hits'],
      ['common-word', 'many-hits'],
    ]);
    expect(flags('1')).toEqual([['common-word'], ['common-word']]);
  });

  it('skips spans inside a cited title or a mantra, and header passages', () => {
    writeSnapshot(
      snap,
      [nature, mind],
      [p1, { uuid: 'p-uuid-9', anchor: 'p-9', content: 'A mind and nature.' }],
      [],
      [{ passage: 'p-1', type: 'inline-title', start: 4, end: 10 }],
    );
    const { candidates, summary } = find(snap, out('run1'));
    expect(ids(candidates)).toEqual(['p-1:14', 'p-9:2', 'p-9:11']);
    expect(summary.skipped).toMatchObject({ sheltered: 1 });
  });
});

describe('bad input', () => {
  it('names a missing snapshot folder, and writes nothing', () => {
    const missing = join(root, 'cache/work/toh1/none/toh1');
    const result = call(['find', missing, out('run1')]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(missing);
    expect(readdirSync(root)).toEqual([]);
  });

  it('refuses a snapshot with no passages', () => {
    writeSnapshot(snap, [nature], []);
    const result = call(['find', snap, out('run1')]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('raw/passages.jsonl');
    expect(readdirSync(root)).not.toContain('scratch');
  });

  it('names a missing run folder for ops, and writes nothing', () => {
    const result = call(['ops', out('nope')]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(out('nope'));
    expect(readdirSync(root)).toEqual([]);
  });

  it('names the missing candidates for ops', () => {
    writeSnapshot(snap, [nature], [p1]);
    const result = call(['ops', root]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(join(root, 'candidates.jsonl'));
  });

  it('refuses --term, --rejections, --many and --chunk without a usable value', () => {
    writeSnapshot(snap, [nature], [p1]);
    for (const args of [
      ['--term'],
      ['--rejections', '--many', '5'],
      ['--term', ''],
      ['--rejections', ''],
      ['--many', 'lots'],
    ])
      expect(call(['find', snap, out('o'), ...args]).status).toBe(1);
    expect(call(['ops', root, '--chunk', 'few']).status).toBe(1);
  });

  it('refuses missing arguments with the usage', () => {
    for (const args of [['find', snap], ['ops']]) {
      const result = call(args);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('eft glossary instances');
    }
  });

  it('needs no network and no credentials', () => {
    writeSnapshot(snap, [nature], [p1]);
    const saved = { ...process.env };
    process.env = { PATH: saved.PATH };
    const fetch = jest.spyOn(globalThis, 'fetch');
    try {
      expect(call(['find', snap, out('run1')]).status).toBe(0);
      expect(call(['ops', out('run1')]).status).toBe(0);
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      process.env = saved;
      fetch.mockRestore();
    }
  });
});

describe('matching mode', () => {
  it('skips a marked entry and lists it in summary.json with the reason', () => {
    writeSnapshot(snap, [{ ...nature, glossMode: 'marked' }, mind], [p1]);
    const { summary, candidates } = find(snap, out('run1'));
    expect(candidates.map((c) => c.term)).toEqual(['g-min']);
    expect(summary.skipped.terms).toEqual([
      { term: 'g-nat', english: 'nature', reason: 'marked' },
    ]);
  });

  it('reads glossMode from a full entry record', () => {
    const entry = (t: Term) => ({
      ...t,
      workUuid: 'w',
      authorityUuid: 'a',
      authority: { uuid: 'a', headword: 'h', definition: '' },
      definition: null,
      definitionRend: null,
      names: [],
      readerDefinition: '',
    });
    writeSnapshot(
      snap,
      [entry({ ...nature, glossMode: 'marked' }), entry(mind)],
      [p1],
    );
    const { candidates, summary } = find(snap, out('run1'));
    expect(candidates.map((c) => c.term)).toEqual(['g-min']);
    expect(summary.skipped.terms.map((t) => t.term)).toEqual(['g-nat']);
  });

  it.each([['match'], [null], ['NULL'], ['Marked'], ['marked\r\n'], ['']])(
    'treats glossMode %p as match',
    (glossMode) => {
      writeSnapshot(snap, [{ ...nature, glossMode }], [p1]);
      const { summary, candidates } = find(snap, out('run1'));
      expect(candidates.map((c) => c.term)).toEqual(['g-nat']);
      expect(summary.skipped.terms).toEqual([]);
    },
  );

  it('treats an entry with no glossMode as match, and says the snapshot has none', () => {
    writeSnapshot(snap, [nature], [p1]);
    const result = call(['find', snap, out('o')]);
    expect(result.stderr).toContain('no glossMode');
    const { summary, candidates } = find(snap, out('run1'));
    expect(candidates).toHaveLength(1);
    expect(summary.glossMode).toEqual({ available: false, marked: 0 });
  });

  it('does not let a marked entry win an overlap against a shorter match', () => {
    writeSnapshot(snap, [{ ...lord, glossMode: 'marked' }, death], [p2]);
    const { candidates } = find(snap, out('run1'));
    expect(candidates.map((c) => c.text)).toEqual(['death']);
  });
});

describe('linked spans', () => {
  it('are never proposed', () => {
    writeSnapshot(
      snap,
      [nature, mind],
      [p1],
      ['g-nat\tnature\tp-1\t1.1\t4\t10\tnature\tu1'],
    );
    const { candidates } = find(snap, out('run1'));
    expect(candidates.map((c) => c.term)).toEqual(['g-min']);
  });
});

describe('one entry at a time', () => {
  beforeEach(() => writeSnapshot(snap, [nature, mind, death, lord], [p1, p2]));

  it('proposes only that entry, as the whole-work run would', () => {
    const whole = find(snap, out('whole'));
    const one = find(snap, out('one'), '--term', 'g-min');
    expect(one.candidates).toEqual(
      whole.candidates.filter((c) => c.term === 'g-min'),
    );
    expect(one.summary.byTerm.map((t) => t.term)).toEqual(['g-min']);
  });

  it('proposes a form two entries share to either of them, as ambiguous', () => {
    const twin: Term = { uuid: 'u-twin', anchor: 'g-twin', english: 'Nature' };
    writeSnapshot(snap, [nature, twin], [p1]);
    const whole = find(snap, out('whole'));
    expect(whole.candidates).toHaveLength(1);
    const owner = whole.candidates[0].term;
    const other = owner === 'g-nat' ? 'g-twin' : 'g-nat';
    const one = find(snap, out('one'), '--term', other);
    expect(one.candidates).toHaveLength(1);
    expect(one.candidates[0]).toMatchObject({
      id: whole.candidates[0].id,
      term: other,
      alsoMatches: [owner],
      flags: ['ambiguous'],
    });
    expect(one.summary.byTerm.map((t) => t.term)).toEqual([other]);
  });

  it('does not propose a short match the whole-work run gives to a longer entry', () => {
    const one = find(snap, out('one'), '--term', 'g-dea');
    expect(one.candidates.map((c) => c.id)).toEqual([]);
  });

  it('lists a marked entry as skipped when it is the one asked for', () => {
    writeSnapshot(snap, [{ ...nature, glossMode: 'marked' }, mind], [p1]);
    const one = find(snap, out('one'), '--term', 'g-nat');
    expect(one.candidates).toEqual([]);
    expect(one.summary.skipped.terms).toEqual([
      { term: 'g-nat', english: 'nature', reason: 'marked' },
    ]);
  });

  it('refuses an anchor the work does not have', () => {
    const result = call(['find', snap, out('one'), '--term', 'g-nope']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('g-nope');
  });
});

describe('eft glossary instances find and data-access', () => {
  it('propose the same candidates from the same work', () => {
    const terms: Term[] = [
      { ...nature, alternatives: 'natures' },
      mind,
      { uuid: 'u-twin', anchor: 'g-twin', english: 'Mind' },
      death,
      lord,
    ];
    const passages = [
      p1,
      p2,
      {
        uuid: 'p-uuid-3',
        anchor: 'p-3',
        label: 'n.1',
        type: 'endnotes',
        content: 'A note on the mantra of mind and a foreign death.',
      },
    ];
    const shelter = { passage: 'p-3', type: 'mantra', start: 14, end: 20 };
    const foreign = {
      passage: 'p-3',
      type: 'span',
      start: 41,
      end: 49,
      content: [{ 'text-style': 'foreign' }],
    };
    // A span that is not foreign leaves its candidate unflagged.
    const emphasis = {
      passage: 'p-3',
      type: 'span',
      start: 24,
      end: 28,
      content: [{ 'text-style': 'emphasis' }],
    };
    writeSnapshot(
      snap,
      terms,
      passages,
      ['g-nat\tnature\tp-1\t1.1\t4\t10\tnature\tu1'],
      [shelter, foreign, emphasis],
    );
    const { candidates } = find(snap, out('run1'));

    const uuidOf = (anchor: string) =>
      passages.find((p) => p.anchor === anchor)?.uuid as string;
    const direct = findGlossaryInstances(
      {
        terms,
        passages: passages.map((p) => ({
          ...p,
          label: p.label ?? '1.1',
          type: p.type ?? 'translation',
        })),
        annotations: [
          {
            passage: uuidOf('p-1'),
            type: 'glossary-instance',
            start: 4,
            end: 10,
            glossary: 'u-nat',
          },
          { ...shelter, passage: uuidOf('p-3') },
          { ...foreign, passage: uuidOf('p-3') },
          { ...emphasis, passage: uuidOf('p-3') },
        ],
      },
      { many: 150 },
    );
    expect(direct.candidates).toEqual(candidates);
    expect(candidates.map((c) => [c.id, c.flags])).toContainEqual([
      'p-3:43',
      ['foreign', 'endnote'],
    ]);
    expect(candidates.find((c) => c.id === 'p-3:24')?.flags).not.toContain(
      'foreign',
    );
  });
});
