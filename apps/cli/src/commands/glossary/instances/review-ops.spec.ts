import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { GlossaryInstanceReview } from '@eightyfourthousand/data-access/ops';
import { call, mind, nature, p1, p2, writeSnapshot } from './fixture';

let root: string;
let snap: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'glossary-review-ops-'));
  snap = join(root, 'cache/work/toh1/20261201T1000Z/toh1');
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

/** Run `review` into `<root>/<name>.json` and read the document. */
const review = (name: string, ...extra: string[]) => {
  const file = join(root, `${name}.json`);
  const result = call(['review', snap, file, ...extra]);
  if (result.status !== 0) throw new Error(result.stderr);
  return {
    file,
    doc: JSON.parse(readFileSync(file, 'utf8')) as GlossaryInstanceReview,
  };
};

/** Run `review-ops` on `doc` into `<root>/ops` and read what it wrote. */
const reviewOps = (doc: GlossaryInstanceReview, out = join(root, 'ops')) => {
  const file = join(root, 'decided.json');
  writeFileSync(file, JSON.stringify(doc));
  const result = call(['review-ops', file, out]);
  if (result.status !== 0) throw new Error(result.stderr);
  const files = existsSync(out) ? readdirSync(out).sort() : [];
  return {
    report: JSON.parse(result.stdout) as { edits: number; files: unknown[] },
    files,
    ops: files.map((f) => readFileSync(join(out, f), 'utf8')),
  };
};

const instance = 'g-nat\tnature\tp-1\t1.1\t4\t10\tnature\tann-1';

describe('eft glossary instances review-ops', () => {
  it('writes nothing for a document with only suggestions', () => {
    writeSnapshot(snap, [mind, nature], [p1, p2], [instance]);
    const { doc } = review('doc');
    for (const r of doc.rows) r.suggestion = { action: 'remove' };
    const { report, files } = reviewOps(doc);
    expect(report.edits).toBe(0);
    expect(files).toEqual([]);
  });

  it('writes the decided rows’ edits', () => {
    writeSnapshot(snap, [mind, nature], [p1, p2], [instance]);
    const { doc } = review('doc');
    const at = (id: string) => {
      const row = doc.rows.find((r) => r.id === id);
      if (!row) throw new Error(`no row ${id}`);
      return row;
    };
    at('p-uuid-1:4:10:u-nat').decision = { action: 'remove' };
    at('p-uuid-1:14:18:u-min').decision = { action: 'keep' };
    at('p-uuid-2:37:43:u-nat').decision = { action: 'move', entry: 'u-min' };
    const { report, files, ops } = reviewOps(doc);
    expect(report).toMatchObject({ edits: 3, adds: 2, removes: 1 });
    expect(files).toEqual(['ops-001.json']);
    expect(JSON.parse(ops[0])).toEqual([
      {
        op: 'remove-annotation',
        passageUuid: 'p-uuid-1',
        annotationUuid: 'ann-1',
      },
      {
        op: 'add-annotation',
        passageUuid: 'p-uuid-1',
        kind: 'glossary-instance',
        start: 14,
        end: 18,
        text: 'mind',
        data: { glossary: 'u-min' },
      },
      {
        op: 'add-annotation',
        passageUuid: 'p-uuid-2',
        kind: 'glossary-instance',
        start: 37,
        end: 43,
        text: 'nature',
        data: { glossary: 'u-min' },
      },
    ]);
  });

  it('clears an earlier run’s ops files', () => {
    writeSnapshot(snap, [mind], [p1]);
    const { doc } = review('doc');
    const out = join(root, 'ops');
    doc.rows[0].decision = { action: 'keep' };
    expect(reviewOps(doc, out).files).toEqual(['ops-001.json']);
    delete doc.rows[0].decision;
    expect(reviewOps(doc, out).files).toEqual([]);
  });

  it('proposes nothing again for an applied removal', () => {
    writeSnapshot(snap, [nature], [p1], [instance]);
    const { doc } = review('doc');
    doc.rows[0].decision = { action: 'remove' };
    const decided = join(root, 'removed.json');
    writeFileSync(decided, JSON.stringify(doc));
    // The removal is applied: the next snapshot has no instance.
    writeSnapshot(snap, [nature], [p1]);
    const { doc: later } = review('later', '--previous', decided);
    expect(later.rows).toHaveLength(1);
    expect(later.rows[0]).toMatchObject({
      annotation: null,
      decision: { action: 'remove' },
    });
    expect(reviewOps(later).report.edits).toBe(0);
  });

  it('refuses a missing document', () => {
    const result = call([
      'review-ops',
      join(root, 'none.json'),
      join(root, 'ops'),
    ]);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('Review document not found');
  });
});
