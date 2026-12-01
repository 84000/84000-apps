import { execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync,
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
  '../../../skills/resolve-glossary-instances/scripts/glossary-instances.mjs',
);

type Term = {
  uuid: string;
  anchor: string;
  english: string;
  alternatives?: string;
  glossMode?: string | null;
};
type Passage = { uuid: string; anchor: string; content: string };

const nature: Term = { uuid: 'u-nat', anchor: 'g-nat', english: 'nature' };
const mind: Term = { uuid: 'u-min', anchor: 'g-min', english: 'mind' };
const death: Term = { uuid: 'u-dea', anchor: 'g-dea', english: 'death' };
const lord: Term = { uuid: 'u-lor', anchor: 'g-lor', english: 'lord of death' };

const p1: Passage = {
  uuid: 'p-uuid-1',
  anchor: 'p-1',
  content: 'The nature of mind is clear.',
};
const p2: Passage = {
  uuid: 'p-uuid-2',
  anchor: 'p-2',
  content: 'The lord of death came, and mind and nature stayed.',
};

let root: string;
let snap: string;
let work: string;

/** A snapshot at `<root>/cache/work/toh1/20261201T1000Z/toh1`, as the layout puts it. */
const writeSnapshot = (
  terms: Term[],
  passages: Passage[],
  instances: string[] = [],
) => {
  mkdirSync(join(snap, 'raw'), { recursive: true });
  mkdirSync(join(snap, 'annotations'), { recursive: true });
  const lines = (rows: unknown[]) =>
    rows.map((r) => JSON.stringify(r)).join('\n') + '\n';
  writeFileSync(join(snap, 'raw/glossary.jsonl'), lines(terms));
  writeFileSync(join(snap, 'raw/passages.jsonl'), lines(passages));
  writeFileSync(
    join(snap, 'anchors.tsv'),
    'anchor\tuuid\tkind\tlabel\ttype\n' +
      passages
        .map((p) => `${p.anchor}\t${p.uuid}\tpassage\t1.1\ttranslation`)
        .join('\n') +
      '\n',
  );
  writeFileSync(
    join(snap, 'annotations/glossary-instances.tsv'),
    ['term\tterm_en\tpassage\tlabel\tstart\tend\ttext\tuuid', ...instances]
      .join('\n')
      .concat('\n'),
  );
  writeFileSync(join(snap, 'annotations/annotations.jsonl'), '');
};

const run = (args: string[]) =>
  execFileSync('node', [SCRIPT, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });

type Summary = {
  skipped: {
    rejected: number;
    terms: { term: string; english: string; reason: string }[];
  };
  glossMode: { available: boolean; marked: number };
  rejections: {
    file: string;
    remembered: number;
    applied: number;
    lapsed: number;
  };
  byTerm: { term: string; found: number }[];
};
type Candidate = { id: string; term: string; text: string; start: number };

const find = (name: string, ...extra: string[]) => {
  const out = join(root, 'scratch', name);
  run(['find', snap, out, ...extra]);
  return {
    out,
    summary: JSON.parse(
      readFileSync(join(out, 'summary.json'), 'utf8'),
    ) as Summary,
    candidates: readFileSync(join(out, 'candidates.jsonl'), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l) as Candidate),
  };
};

const ids = (candidates: Candidate[]) => candidates.map((c) => c.id);
const decide = (out: string, decisions: object) => {
  writeFileSync(join(out, 'decisions.json'), JSON.stringify(decisions));
  return JSON.parse(run(['ops', out]));
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'glossary-instances-'));
  work = join(root, 'cache/work/toh1');
  snap = join(work, '20261201T1000Z/toh1');
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('matching mode', () => {
  it('skips a marked entry and lists it in summary.json with the reason', () => {
    writeSnapshot([{ ...nature, glossMode: 'marked' }, mind], [p1]);
    const { summary, candidates } = find('run1');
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
      [entry({ ...nature, glossMode: 'marked' }), entry(mind)],
      [p1],
    );
    const { candidates, summary } = find('run1');
    expect(candidates.map((c) => c.term)).toEqual(['g-min']);
    expect(summary.skipped.terms.map((t) => t.term)).toEqual(['g-nat']);
  });

  it.each([['match'], [null], ['NULL'], ['Marked'], ['marked\r\n'], ['']])(
    'treats glossMode %p as match',
    (glossMode) => {
      writeSnapshot([{ ...nature, glossMode }], [p1]);
      const { summary, candidates } = find('run1');
      expect(candidates.map((c) => c.term)).toEqual(['g-nat']);
      expect(summary.skipped.terms).toEqual([]);
    },
  );

  it('treats an entry with no glossMode as match, and says the snapshot has none', () => {
    writeSnapshot([nature], [p1]);
    const result = spawnSync('node', [SCRIPT, 'find', snap, join(root, 'o')], {
      encoding: 'utf8',
    });
    expect(result.stderr).toContain('no glossMode');
    const { summary, candidates } = find('run1');
    expect(candidates).toHaveLength(1);
    expect(summary.glossMode).toEqual({ available: false, marked: 0 });
  });

  it('does not let a marked entry win an overlap against a shorter match', () => {
    writeSnapshot([{ ...lord, glossMode: 'marked' }, death], [p2]);
    const { candidates } = find('run1');
    expect(candidates.map((c) => c.text)).toEqual(['death']);
  });
});

describe('remembered rejections', () => {
  beforeEach(() => writeSnapshot([nature, mind, death, lord], [p1, p2]));

  it('proposes nothing over a dropped span on the next run', () => {
    const first = find('run1');
    expect(ids(first.candidates)).toEqual(
      expect.arrayContaining(['p-1:4', 'p-1:14', 'p-2:4']),
    );
    const result = decide(first.out, { drop: ['p-1:4', 'p-2:4'] });
    expect(result.rejected).toBe(2);

    const second = find('run2');
    expect(ids(second.candidates)).not.toContain('p-1:4');
    expect(ids(second.candidates)).not.toContain('p-2:4');
    expect(second.candidates).toHaveLength(first.candidates.length - 2);
    expect(second.summary.rejections.applied).toBe(2);
    // "lord of death", the "death" inside it, and "nature".
    expect(second.summary.skipped.rejected).toBe(3);
  });

  it('saves them next to the snapshot, and forgets them when the file is deleted', () => {
    const first = find('run1');
    decide(first.out, { drop: ['p-1:4'] });
    const file = join(work, 'glossary-rejections.json');
    expect(existsSync(file)).toBe(true);
    expect(first.summary.rejections.file).toBe(file);

    rmSync(file);
    const second = find('run2');
    expect(ids(second.candidates)).toContain('p-1:4');
    expect(second.summary.rejections.applied).toBe(0);
  });

  it('is not tied to one entry', () => {
    // "lord of death" (g-lor) is dropped; "death" (g-dea) overlaps it.
    const first = find('run1');
    const lordCandidate = first.candidates.find((c) => c.term === 'g-lor');
    expect(lordCandidate).toBeDefined();
    decide(first.out, { drop: [lordCandidate?.id] });

    const second = find('run2');
    expect(second.candidates.map((c) => c.text)).not.toContain('death');
    expect(second.candidates.map((c) => c.term)).not.toContain('g-lor');
  });

  it('remembers a pick of none, but not a dropped term or a chosen term', () => {
    const first = find('run1');
    const result = decide(first.out, {
      dropTerms: ['g-min'],
      pick: { 'p-1:4': 'none', 'p-1:14': 'g-min' },
    });
    expect(result.rejected).toBe(1);
    const second = find('run2');
    expect(ids(second.candidates)).not.toContain('p-1:4');
    expect(ids(second.candidates)).toContain('p-1:14');
  });

  it('lapses when the text at the span has changed', () => {
    const first = find('run1');
    decide(first.out, { drop: ['p-1:4'] });

    writeSnapshot(
      [nature, mind, death, lord],
      [{ ...p1, content: 'The essence of mind is clear.' }, p2],
    );
    const afterEdit = find('run2');
    expect(afterEdit.summary.rejections).toMatchObject({
      remembered: 1,
      applied: 0,
      lapsed: 1,
    });
    // The text at the span is "nature" again: the rejection holds once more.
    writeSnapshot([nature, mind, death, lord], [p1, p2]);
    expect(ids(find('run3').candidates)).not.toContain('p-1:4');

    // Edited at the span itself: proposed again.
    writeSnapshot(
      [nature, mind, death, lord],
      [{ ...p1, content: 'A nature of mind is clear.' }, p2],
    );
    expect(ids(find('run4').candidates)).toContain('p-1:2');
  });

  it('remembers a span again when it is rejected after its text changed', () => {
    const first = find('run1');
    decide(first.out, { drop: ['p-1:4'] });
    writeSnapshot(
      [nature, mind, death, lord],
      [{ ...p1, content: 'The mind of nature is clear.' }, p2],
    );
    const edited = find('run2');
    expect(ids(edited.candidates)).toContain('p-1:4');
    expect(decide(edited.out, { drop: ['p-1:4'] }).rejected).toBe(1);
    expect(ids(find('run3').candidates)).not.toContain('p-1:4');
  });

  it('is not changed by an edit to another passage', () => {
    const first = find('run1');
    decide(first.out, { drop: ['p-1:4'] });
    writeSnapshot(
      [nature, mind, death, lord],
      [p1, { ...p2, content: 'Something else entirely.' }],
    );
    const second = find('run2');
    expect(ids(second.candidates)).not.toContain('p-1:4');
    expect(second.summary.rejections.applied).toBe(1);
  });

  it('is idempotent and keeps earlier rejections when ops runs again', () => {
    const first = find('run1');
    decide(first.out, { drop: ['p-1:4'] });
    expect(decide(first.out, { drop: ['p-1:4', 'p-1:14'] })).toMatchObject({
      rejected: 1,
      remembered: 2,
    });
    const stored = JSON.parse(
      readFileSync(join(work, 'glossary-rejections.json'), 'utf8'),
    );
    expect(stored.rejections).toHaveLength(2);
  });

  it('remembers a span once when it is both dropped and picked as none', () => {
    const first = find('run1');
    const result = decide(first.out, {
      drop: ['p-1:4'],
      pick: { 'p-1:4': 'none' },
    });
    expect(result).toMatchObject({ rejected: 1, remembered: 1 });
  });

  it('refuses an ops run from before rejections were remembered', () => {
    const first = find('run1');
    const path = join(first.out, 'summary.json');
    const summary = JSON.parse(readFileSync(path, 'utf8'));
    delete summary.rejections;
    writeFileSync(path, JSON.stringify(summary));
    expect(() => decide(first.out, { drop: ['p-1:4'] })).toThrow(
      /run find again/,
    );
  });

  it('refuses --term or --rejections without a value', () => {
    expect(() => run(['find', snap, join(root, 'o'), '--term'])).toThrow();
    expect(() =>
      run(['find', snap, join(root, 'o'), '--rejections', '--many', '5']),
    ).toThrow();
  });

  it('reports a term picked for a remembered span as unmatched', () => {
    const first = find('run1');
    decide(first.out, { drop: ['p-1:4'] });
    const second = find('run2');
    const result = decide(second.out, { pick: { 'p-1:4': 'g-nat' } });
    expect(result.unmatched).toEqual(['p-1:4']);
    expect(decide(second.out, { pick: { 'p-1:4': 'none' } }).unmatched).toBe(
      undefined,
    );
  });

  it('does not report a remembered drop as unmatched after a re-find', () => {
    const first = find('run1');
    decide(first.out, { drop: ['p-1:4'] });
    const second = find('run2');
    const result = decide(second.out, { drop: ['p-1:4'] });
    expect(result.unmatched).toBeUndefined();
    expect(result.rejected).toBe(0);
  });

  it('still reports a decision for a candidate that never existed', () => {
    const first = find('run1');
    expect(decide(first.out, { drop: ['p-9:9'] }).unmatched).toEqual(['p-9:9']);
  });

  it('writes nothing but the confirmed instances into the ops files', () => {
    const first = find('run1');
    const result = decide(first.out, { drop: ['p-1:4'] });
    const edits = result.files.flatMap((f: { file: string }) =>
      JSON.parse(readFileSync(join(first.out, f.file), 'utf8')),
    );
    expect(edits).toHaveLength(first.candidates.length - 1);
    expect(edits.every((e: { op: string }) => e.op === 'add-annotation')).toBe(
      true,
    );
  });

  it('is read from --rejections when given', () => {
    const file = join(root, 'elsewhere.json');
    const first = find('run1', '--rejections', file);
    decide(first.out, { drop: ['p-1:4'] });
    expect(existsSync(file)).toBe(true);
    expect(existsSync(join(work, 'glossary-rejections.json'))).toBe(false);
    expect(ids(find('run2', '--rejections', file).candidates)).not.toContain(
      'p-1:4',
    );
  });
});

describe('linked spans', () => {
  it('are never proposed', () => {
    writeSnapshot(
      [nature, mind],
      [p1],
      ['g-nat\tnature\tp-1\t1.1\t4\t10\tnature\tu1'],
    );
    const { candidates } = find('run1');
    expect(candidates.map((c) => c.term)).toEqual(['g-min']);
  });
});

describe('one entry at a time', () => {
  beforeEach(() => writeSnapshot([nature, mind, death, lord], [p1, p2]));

  it('proposes only that entry, as the whole-work run would', () => {
    const whole = find('whole');
    const one = find('one', '--term', 'g-min');
    expect(one.candidates).toEqual(
      whole.candidates.filter((c) => c.term === 'g-min'),
    );
    expect(one.summary.byTerm.map((t) => t.term)).toEqual(['g-min']);
  });

  it('proposes a form two entries share to either of them, as ambiguous', () => {
    const twin: Term = { uuid: 'u-twin', anchor: 'g-twin', english: 'Nature' };
    writeSnapshot([nature, twin], [p1]);
    const whole = find('whole');
    expect(whole.candidates).toHaveLength(1);
    const owner = whole.candidates[0].term;
    const other = owner === 'g-nat' ? 'g-twin' : 'g-nat';
    const one = find('one', '--term', other);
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
    const one = find('one', '--term', 'g-dea');
    expect(one.candidates.map((c) => c.id)).toEqual([]);
  });

  it('applies rejections made in a whole-work run, and the reverse', () => {
    const whole = find('whole');
    decide(whole.out, { drop: ['p-1:4', 'p-2:37'] });
    const one = find('one', '--term', 'g-nat');
    expect(ids(one.candidates)).toEqual([]);
    expect(one.summary.rejections.applied).toBe(2);

    // Rejected while running on one entry, remembered in the whole-work run.
    const mindOnly = find('mind', '--term', 'g-min');
    decide(mindOnly.out, { drop: ['p-1:14'] });
    expect(ids(find('again').candidates)).not.toContain('p-1:14');
  });

  it('counts only the rejections that applied to that entry', () => {
    const whole = find('whole');
    decide(whole.out, { drop: ['p-1:4', 'p-1:14'] });
    expect(find('one', '--term', 'g-min').summary.rejections.applied).toBe(1);
  });

  it('lists a marked entry as skipped when it is the one asked for', () => {
    writeSnapshot([{ ...nature, glossMode: 'marked' }, mind], [p1]);
    const one = find('one', '--term', 'g-nat');
    expect(one.candidates).toEqual([]);
    expect(one.summary.skipped.terms).toEqual([
      { term: 'g-nat', english: 'nature', reason: 'marked' },
    ]);
  });

  it('refuses an anchor the work does not have', () => {
    expect(() => find('one', '--term', 'g-nope')).toThrow();
  });
});
