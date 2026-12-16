import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { GlossaryInstanceReview } from '@eightyfourthousand/data-access/ops';
import {
  call,
  mind,
  nature,
  p1,
  p2,
  writeSnapshot,
  type Term,
} from './fixture';

let root: string;
let snap: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'glossary-review-'));
  snap = join(root, 'cache/work/toh1/20261201T1000Z/toh1');
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

const sems = {
  language: 'Bo-Ltn',
  content: 'sems',
  contentTransformed: 'སེམས།',
};
const terms: Term[] = [
  { ...mind, names: [sems] } as Term,
  nature,
  { uuid: 'u-twin', anchor: 'g-twin', english: 'Mind' },
];

/** Run `review`, and read the document it wrote. */
const review = (out: string, ...extra: string[]) => {
  const result = call(['review', snap, out, ...extra]);
  if (result.status !== 0) throw new Error(result.stderr);
  const { file } = JSON.parse(result.stdout) as { file: string };
  return {
    file,
    stats: JSON.parse(result.stdout),
    doc: JSON.parse(readFileSync(file, 'utf8')) as GlossaryInstanceReview,
  };
};

const ids = (doc: GlossaryInstanceReview) =>
  doc.rows.map((r) => `${r.id} ${r.annotation ?? '-'} ${r.flags.join(',')}`);

describe('eft glossary instances review', () => {
  it('writes a row for each instance and each entry’s match into a folder', () => {
    writeSnapshot(
      snap,
      terms,
      [p1, p2],
      ['g-nat\tnature\tp-1\t1.1\t4\t10\tnature\tann-1'],
    );
    mkdirSync(join(snap, 'tibetan'));
    writeFileSync(
      join(snap, 'tibetan/04-translation.md'),
      '[p-1 1.1] F.12 སེམས་ཀྱི་རང་བཞིན།\n',
    );
    writeFileSync(
      join(snap, 'manifest.json'),
      JSON.stringify({ workUuid: 'w-1', tohs: ['toh1'] }),
    );
    const { file, doc, stats } = review(join(root, 'out'));
    expect(file).toBe(join(root, 'out', 'toh1_glossary-instances.json'));
    expect(doc.work).toEqual({ uuid: 'w-1', toh: 'toh1' });
    expect(ids(doc)).toEqual([
      'p-uuid-1:4:10:u-nat ann-1 ',
      'p-uuid-1:14:18:u-min - shared-span',
      'p-uuid-1:14:18:u-twin - shared-span,proper-lowercase',
      'p-uuid-2:28:32:u-min - not-aligned,shared-span',
      'p-uuid-2:28:32:u-twin - shared-span,proper-lowercase',
      'p-uuid-2:37:43:u-nat - ',
    ]);
    expect(doc.entries[0].tibetan).toEqual([
      { wylie: 'sems', script: 'སེམས།' },
    ]);
    expect(stats).toMatchObject({ rows: 6, existing: 1, new: 5 });
  });

  it('writes to a file path, and reads Tibetan names from glossary.md', () => {
    writeSnapshot(snap, [mind], [p1]);
    writeFileSync(
      join(snap, 'glossary.md'),
      '[g-min #1] en: mind | bo: རང་། | wylie: rang\n',
    );
    mkdirSync(join(snap, 'tibetan'));
    writeFileSync(join(snap, 'tibetan/04-translation.md'), '[p-1 1.1] སེམས།\n');
    const { file, doc } = review(join(root, 'out', 'review.json'));
    expect(file).toBe(join(root, 'out', 'review.json'));
    expect(doc.work.toh).toBe('toh1');
    expect(doc.entries[0].tibetan).toEqual([{ wylie: 'rang', script: 'རང་།' }]);
    expect(ids(doc)).toEqual(['p-uuid-1:14:18:u-min - tibetan-not-found']);
  });

  it('searches a Wylie-only name as script, across joined segments', () => {
    const wylieOnly = {
      ...sems,
      content: 'sems can',
      contentTransformed: null,
    };
    writeSnapshot(snap, [{ ...mind, names: [wylieOnly] } as Term], [p1, p2]);
    mkdirSync(join(snap, 'tibetan'));
    writeFileSync(
      join(snap, 'tibetan/04-translation.md'),
      '[p-1 1.1] F.12 སེམས།\n[p-2 1.2] F.12 ཀྱི་སེམས\u200B\n[p-2 1.2] ཅན། ཀྱི།\n',
    );
    const { doc } = review(join(root, 'out.json'));
    expect(doc.entries[0].tibetan).toEqual([
      { wylie: 'sems can', script: 'སེམས་ཅན' },
    ]);
    expect(ids(doc)).toEqual([
      'p-uuid-1:14:18:u-min - tibetan-not-found',
      'p-uuid-2:28:32:u-min - ',
    ]);
  });

  it('leaves out a link to an entry not in the glossary, and says so', () => {
    writeSnapshot(
      snap,
      [mind],
      [p1],
      ['g-gone\tmind\tp-1\t1.1\t14\t18\tmind\tann-1'],
    );
    const { doc, stats } = review(join(root, 'out.json'));
    expect(doc.rows.map((r) => r.entry)).toEqual(['u-min']);
    expect(stats.unresolved).toBe(1);
  });

  it('keeps a removal applied since, and lapses a decision on changed text', () => {
    writeSnapshot(
      snap,
      [mind],
      [p1, p2],
      ['g-min\tmind\tp-1\t1.1\t14\t18\tmind\tann-1'],
    );
    const first = review(join(root, 'first.json')).doc;
    const decided = {
      ...first,
      revision: 3,
      rows: first.rows.map((r) => ({
        ...r,
        decision: { action: 'remove', by: 'ed', at: '2026-12-16' },
      })),
    };
    writeFileSync(join(root, 'decided.json'), JSON.stringify(decided));

    // The removal was applied, and p-2's "mind" became "Mind".
    writeSnapshot(
      snap,
      [mind],
      [p1, { ...p2, content: p2.content.replace(' mind ', ' Mind ') }],
    );
    const { doc, stats } = review(
      join(root, 'second.json'),
      '--previous',
      join(root, 'decided.json'),
    );
    expect(doc.revision).toBe(3);
    expect(doc.rows.map((r) => [r.id, r.annotation, r.decision])).toEqual([
      [
        'p-uuid-1:14:18:u-min',
        null,
        { action: 'remove', by: 'ed', at: '2026-12-16' },
      ],
      [
        'p-uuid-2:28:32:u-min',
        null,
        { action: 'remove', by: 'ed', at: '2026-12-16', lapsed: true },
      ],
    ]);
    expect(stats.previous).toEqual({ carried: 2, lapsed: 1, kept: 0 });
  });

  it('refuses a missing previous document', () => {
    writeSnapshot(snap, [mind], [p1]);
    const result = call([
      'review',
      snap,
      join(root, 'out'),
      '--previous',
      join(root, 'none.json'),
    ]);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('Previous review not found');
  });
});
