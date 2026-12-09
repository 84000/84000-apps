import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  call,
  death,
  decide,
  find,
  ids,
  lord,
  mind,
  nature,
  p1,
  p2,
  readText,
  writeSnapshot,
} from './fixture';

let root: string;
let snap: string;
let work: string;
const out = (name: string) => join(root, 'scratch', name);

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'glossary-instances-'));
  work = join(root, 'cache/work/toh1');
  snap = join(work, '20261201T1000Z/toh1');
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('eft glossary instances ops', () => {
  beforeEach(() => writeSnapshot(snap, [nature, mind, death, lord], [p1, p2]));

  it('writes an add-annotation edit for each candidate the decisions leave', () => {
    const first = find(snap, out('run1'));
    const result = decide(first.out, { drop: ['p-1:4'] });
    expect(result).toMatchObject({
      edits: first.candidates.length - 1,
      rejected: 1,
      remembered: 1,
    });
    const edits = result.files.flatMap((f: { file: string }) =>
      JSON.parse(readText(first.out, f.file)),
    );
    expect(edits).toHaveLength(first.candidates.length - 1);
    expect(edits[0]).toEqual({
      op: 'add-annotation',
      passageUuid: 'p-uuid-1',
      kind: 'glossary-instance',
      start: 14,
      end: 18,
      text: 'mind',
      data: { glossary: 'u-min' },
    });
    expect(edits.every((e: { op: string }) => e.op === 'add-annotation')).toBe(
      true,
    );
  });

  it('splits into files of about --chunk edits, keeping a passage together', () => {
    const first = find(snap, out('run1'));
    const result = decide(first.out, {}, '--chunk', '2');
    // p-1 has two edits and p-2 three, which stay in one file.
    expect(result.files).toEqual([
      { file: 'ops-001.json', edits: 2 },
      { file: 'ops-002.json', edits: 3 },
    ]);
    expect(readdirSync(first.out).filter((f) => f.startsWith('ops-'))).toEqual([
      'ops-001.json',
      'ops-002.json',
    ]);
    expect(
      decide(first.out, {}, '--chunk', '0').files.map(
        (f: { edits: number }) => f.edits,
      ),
    ).toEqual([2, 3]);
  });

  it('chooses the entry for a pick, and leaves out a dropped entry', () => {
    const first = find(snap, out('run1'));
    const result = decide(first.out, {
      dropTerms: ['g-min'],
      pick: { 'p-1:4': 'g-min' },
    });
    const edits = result.files.flatMap((f: { file: string }) =>
      JSON.parse(readText(first.out, f.file)),
    );
    expect(
      edits.map((e: { data: { glossary: string } }) => e.data.glossary),
    ).toEqual(['u-lor', 'u-nat']);
    expect(edits).toHaveLength(first.candidates.length - 3);
  });

  it('reports a candidate it cannot place, and an entry it does not know', () => {
    const first = find(snap, out('run1'));
    expect(decide(first.out, { drop: ['p-9:9'] }).unmatched).toEqual(['p-9:9']);
    expect(decide(first.out, { dropTerms: ['g-nope'] }).unmatched).toEqual([
      'g-nope',
    ]);
  });

  it('refuses a run from before rejections were remembered', () => {
    const first = find(snap, out('run1'));
    const path = join(first.out, 'summary.json');
    const summary = JSON.parse(readFileSync(path, 'utf8'));
    delete summary.rejections;
    writeFileSync(path, JSON.stringify(summary));
    writeFileSync(join(first.out, 'decisions.json'), '{"drop":["p-1:4"]}');
    const result = call(['ops', first.out]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('run find again');
  });

  it('writes no rejection when a decision names an unknown entry', () => {
    const first = find(snap, out('run1'));
    writeFileSync(
      join(first.out, 'decisions.json'),
      '{"drop":["p-1:4"],"pick":{"p-1:14":"g-nope"}}',
    );
    const result = call(['ops', first.out]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('g-nope');
    expect(existsSync(join(work, 'glossary-rejections.json'))).toBe(false);
    expect(readdirSync(first.out).some((f) => f.startsWith('ops-'))).toBe(
      false,
    );
  });
});

describe('remembered rejections', () => {
  beforeEach(() => writeSnapshot(snap, [nature, mind, death, lord], [p1, p2]));

  it('proposes nothing over a dropped span on the next run', () => {
    const first = find(snap, out('run1'));
    expect(ids(first.candidates)).toEqual(
      expect.arrayContaining(['p-1:4', 'p-1:14', 'p-2:4']),
    );
    expect(decide(first.out, { drop: ['p-1:4', 'p-2:4'] }).rejected).toBe(2);

    const second = find(snap, out('run2'));
    expect(ids(second.candidates)).not.toContain('p-1:4');
    expect(ids(second.candidates)).not.toContain('p-2:4');
    expect(second.candidates).toHaveLength(first.candidates.length - 2);
    expect(second.summary.rejections.applied).toBe(2);
    // "lord of death", the "death" inside it, and "nature".
    expect(second.summary.skipped.rejected).toBe(3);
  });

  it('saves them next to the snapshot, and forgets them when the file is deleted', () => {
    const first = find(snap, out('run1'));
    decide(first.out, { drop: ['p-1:4'] });
    const file = join(work, 'glossary-rejections.json');
    expect(existsSync(file)).toBe(true);
    expect(first.summary.rejections.file).toBe(file);

    rmSync(file);
    const second = find(snap, out('run2'));
    expect(ids(second.candidates)).toContain('p-1:4');
    expect(second.summary.rejections.applied).toBe(0);
  });

  it('writes the file in the format editors already have', () => {
    const first = find(snap, out('run1'));
    decide(first.out, { drop: ['p-1:4'] });
    expect(readText(work, 'glossary-rejections.json')).toBe(
      JSON.stringify(
        {
          version: 1,
          rejections: [
            {
              id: 'p-1:4',
              passage: 'p-uuid-1',
              anchor: 'p-1',
              start: 4,
              end: 10,
              text: 'nature',
              rejectedAt: '2026-12-08T10:00:00.000Z',
            },
          ],
        },
        null,
        1,
      ),
    );
  });

  it('honours a file the bundled script wrote, and adds to it', () => {
    const file = join(work, 'glossary-rejections.json');
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(
      file,
      JSON.stringify(
        {
          version: 1,
          rejections: [
            {
              id: 'p-1:4',
              passage: 'p-uuid-1',
              anchor: 'p-1',
              start: 4,
              end: 10,
              text: 'nature',
              rejectedAt: '2026-11-30T09:00:00.000Z',
            },
          ],
        },
        null,
        1,
      ),
    );
    const first = find(snap, out('run1'));
    expect(ids(first.candidates)).not.toContain('p-1:4');
    expect(first.summary.rejections).toMatchObject({
      remembered: 1,
      applied: 1,
    });
    expect(decide(first.out, { drop: ['p-1:14'] })).toMatchObject({
      rejected: 1,
      remembered: 2,
    });
    const stored = JSON.parse(readText(file));
    expect(stored.rejections.map((r: { id: string }) => r.id)).toEqual([
      'p-1:4',
      'p-1:14',
    ]);
    expect(stored.rejections[0].rejectedAt).toBe('2026-11-30T09:00:00.000Z');
  });

  it('refuses a rejections file it cannot read, naming it', () => {
    const file = join(work, 'glossary-rejections.json');
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, '{not json');
    const result = call(['find', snap, out('run1')]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(file);
  });

  it('is not tied to one entry', () => {
    // "lord of death" (g-lor) is dropped; "death" (g-dea) overlaps it.
    const first = find(snap, out('run1'));
    const lordCandidate = first.candidates.find((c) => c.term === 'g-lor');
    expect(lordCandidate).toBeDefined();
    decide(first.out, { drop: [lordCandidate?.id] });

    const second = find(snap, out('run2'));
    expect(second.candidates.map((c) => c.text)).not.toContain('death');
    expect(second.candidates.map((c) => c.term)).not.toContain('g-lor');
  });

  it('remembers a pick of none, but not a dropped term or a chosen term', () => {
    const first = find(snap, out('run1'));
    const result = decide(first.out, {
      dropTerms: ['g-min'],
      pick: { 'p-1:4': 'none', 'p-1:14': 'g-min' },
    });
    expect(result.rejected).toBe(1);
    const second = find(snap, out('run2'));
    expect(ids(second.candidates)).not.toContain('p-1:4');
    expect(ids(second.candidates)).toContain('p-1:14');
  });

  it('lapses when the text at the span has changed', () => {
    const first = find(snap, out('run1'));
    decide(first.out, { drop: ['p-1:4'] });

    writeSnapshot(
      snap,
      [nature, mind, death, lord],
      [{ ...p1, content: 'The essence of mind is clear.' }, p2],
    );
    const afterEdit = find(snap, out('run2'));
    expect(afterEdit.summary.rejections).toMatchObject({
      remembered: 1,
      applied: 0,
      lapsed: 1,
    });
    // The text at the span is "nature" again: the rejection holds once more.
    writeSnapshot(snap, [nature, mind, death, lord], [p1, p2]);
    expect(ids(find(snap, out('run3')).candidates)).not.toContain('p-1:4');

    // Edited at the span itself: proposed again.
    writeSnapshot(
      snap,
      [nature, mind, death, lord],
      [{ ...p1, content: 'A nature of mind is clear.' }, p2],
    );
    expect(ids(find(snap, out('run4')).candidates)).toContain('p-1:2');
  });

  it('remembers a span again when it is rejected after its text changed', () => {
    const first = find(snap, out('run1'));
    decide(first.out, { drop: ['p-1:4'] });
    writeSnapshot(
      snap,
      [nature, mind, death, lord],
      [{ ...p1, content: 'The mind of nature is clear.' }, p2],
    );
    const edited = find(snap, out('run2'));
    expect(ids(edited.candidates)).toContain('p-1:4');
    expect(decide(edited.out, { drop: ['p-1:4'] }).rejected).toBe(1);
    expect(ids(find(snap, out('run3')).candidates)).not.toContain('p-1:4');
  });

  it('is not changed by an edit to another passage', () => {
    const first = find(snap, out('run1'));
    decide(first.out, { drop: ['p-1:4'] });
    writeSnapshot(
      snap,
      [nature, mind, death, lord],
      [p1, { ...p2, content: 'Something else entirely.' }],
    );
    const second = find(snap, out('run2'));
    expect(ids(second.candidates)).not.toContain('p-1:4');
    expect(second.summary.rejections.applied).toBe(1);
  });

  it('is idempotent and keeps earlier rejections when ops runs again', () => {
    const first = find(snap, out('run1'));
    decide(first.out, { drop: ['p-1:4'] });
    expect(decide(first.out, { drop: ['p-1:4', 'p-1:14'] })).toMatchObject({
      rejected: 1,
      remembered: 2,
    });
    const stored = JSON.parse(readText(work, 'glossary-rejections.json'));
    expect(stored.rejections).toHaveLength(2);
  });

  it('remembers a span once when it is both dropped and picked as none', () => {
    const first = find(snap, out('run1'));
    const result = decide(first.out, {
      drop: ['p-1:4'],
      pick: { 'p-1:4': 'none' },
    });
    expect(result).toMatchObject({ rejected: 1, remembered: 1 });
  });

  it('reports a term picked for a remembered span as unmatched', () => {
    const first = find(snap, out('run1'));
    decide(first.out, { drop: ['p-1:4'] });
    const second = find(snap, out('run2'));
    const result = decide(second.out, { pick: { 'p-1:4': 'g-nat' } });
    expect(result.unmatched).toEqual(['p-1:4']);
    expect(decide(second.out, { pick: { 'p-1:4': 'none' } }).unmatched).toBe(
      undefined,
    );
  });

  it('does not report a remembered drop as unmatched after a re-find', () => {
    const first = find(snap, out('run1'));
    decide(first.out, { drop: ['p-1:4'] });
    const second = find(snap, out('run2'));
    const result = decide(second.out, { drop: ['p-1:4'] });
    expect(result.unmatched).toBeUndefined();
    expect(result.rejected).toBe(0);
  });

  it('applies rejections made in a whole-work run to one entry, and the reverse', () => {
    const whole = find(snap, out('whole'));
    decide(whole.out, { drop: ['p-1:4', 'p-2:37'] });
    const one = find(snap, out('one'), '--term', 'g-nat');
    expect(ids(one.candidates)).toEqual([]);
    expect(one.summary.rejections.applied).toBe(2);

    // Rejected while running on one entry, remembered in the whole-work run.
    const mindOnly = find(snap, out('mind'), '--term', 'g-min');
    decide(mindOnly.out, { drop: ['p-1:14'] });
    expect(ids(find(snap, out('again')).candidates)).not.toContain('p-1:14');
  });

  it('counts only the rejections that applied to that entry', () => {
    const whole = find(snap, out('whole'));
    decide(whole.out, { drop: ['p-1:4', 'p-1:14'] });
    expect(
      find(snap, out('one'), '--term', 'g-min').summary.rejections.applied,
    ).toBe(1);
  });

  it('is read from --rejections when given', () => {
    const file = join(root, 'elsewhere.json');
    const first = find(snap, out('run1'), '--rejections', file);
    decide(first.out, { drop: ['p-1:4'] });
    expect(existsSync(file)).toBe(true);
    expect(existsSync(join(work, 'glossary-rejections.json'))).toBe(false);
    expect(
      ids(find(snap, out('run2'), '--rejections', file).candidates),
    ).not.toContain('p-1:4');
  });
});
