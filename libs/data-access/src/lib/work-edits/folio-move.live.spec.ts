/**
 * @jest-environment node
 */
// Moving a work's offset-0 folio markers into a new passage with one
// apply-work-edits call, against a local Supabase. Live (see live.fixture.ts):
// builds a scratch work catalogued under two tohs and deletes it in afterAll.
import {
  Scratch,
  check,
  describeLive,
  select,
  serviceClient,
  signedInClient,
  uid,
} from '../../live.fixture';
import type { DataClient } from '../types';
import { applyWorkEdits } from './apply-work-edits';

jest.setTimeout(120_000);

type Marker = { uuid: string; entity: string; text: string; toh: string };

type FolioWork = {
  work: string;
  tohA: string;
  tohB: string;
  p11: string;
  markers: Marker[];
};

const catalogued: { work: string; toh: string }[] = [];

const freshToh = () => `toh${700000 + Math.floor(Math.random() * 299999)}`;

const markerData = (m: Marker) => ({
  entity: m.entity,
  linkType: 'folio',
  text: m.text,
  linkToh: m.toh,
  isSameWork: true,
});

/**
 * A work catalogued as tohA and tohB whose 1.1 holds three offset-0 folio
 * markers, stored out of folio order: F.106.a (A), F.233.a (B), F.105.b (A).
 */
const buildFolioWork = async (s: Scratch): Promise<FolioWork> => {
  const db = s.db;
  const work = await s.work();
  const tohA = freshToh();
  let tohB = freshToh();
  while (tohB === tohA) tohB = freshToh();
  for (const toh of [tohA, tohB]) {
    const { error } = await db
      .from('work_toh')
      .insert({ work_uuid: work, toh_clean: toh });
    check(error, 'insert work_toh');
    catalogued.push({ work, toh });
  }

  const content = 'Homage to the Three Jewels.';
  const p11 = uid();
  const { error: pErr } = await db.from('passages').insert({
    uuid: p11,
    work_uuid: work,
    label: '1.1',
    sort: 20,
    type: 'translation',
    content,
  });
  check(pErr, 'insert 1.1');

  const markers = (
    [
      ['F.106.a', tohA],
      ['F.233.a', tohB],
      ['F.105.b', tohA],
    ] as const
  ).map(([text, toh]) => ({ uuid: uid(), entity: uid(), text, toh }));
  for (const [i, m] of markers.entries()) {
    const { error } = await db.from('passage_annotations').insert({
      uuid: m.uuid,
      passage_uuid: p11,
      type: 'mention',
      start: 0,
      end: 0,
      toh: m.toh,
      content: [
        { uuid: m.entity },
        { type: 'folio' },
        { text: m.text },
        { same_work: true },
        { toh: m.toh },
      ],
    });
    check(error, `insert marker ${i}`);
  }
  const { error: aErr } = await db.from('passage_annotations').insert({
    uuid: uid(),
    passage_uuid: p11,
    type: 'paragraph',
    start: 0,
    end: content.length,
    content: [],
  });
  check(aErr, 'insert paragraph');

  return { work, tohA, tohB, p11, markers };
};

const moveOps = (f: FolioWork) => [
  { op: 'insert-passage', key: 'head', before: f.p11, content: '' },
  ...f.markers.map((m) => ({
    op: 'add-annotation',
    passageUuid: 'head',
    kind: 'mention',
    start: 0,
    data: markerData(m),
    toh: [m.toh],
  })),
  ...f.markers.map((m) => ({
    op: 'remove-annotation',
    passageUuid: f.p11,
    annotationUuid: m.uuid,
  })),
];

/** The work's passages and annotation rows, without sorts or versions. */
const snapshotWork = async (db: DataClient, work: string) => {
  const { data, error } = await db
    .from('passages')
    .select('uuid, label, type, content')
    .eq('work_uuid', work)
    .order('uuid');
  check(error, 'select passages');
  const passages = data ?? [];
  const annotations = await select(
    db,
    'passage_annotations',
    'passage_uuid',
    passages.map((p) => p.uuid as string),
    'uuid, passage_uuid, type, start, end, content, toh',
  );
  return { passages, annotations };
};

const contentSet = (content: unknown) =>
  (content as unknown[]).map((c) => JSON.stringify(c)).sort();

describeLive('apply-work-edits moves folio markers into a new passage', () => {
  let db: DataClient;
  let editor: DataClient;
  let s: Scratch;
  let f: FolioWork;

  const run = (ops: unknown[], dryRun = false) =>
    applyWorkEdits({
      client: editor,
      workUuid: f.work,
      ops: ops as never,
      dryRun,
    });

  beforeAll(() => {
    db = serviceClient();
    editor = signedInClient('editor');
    s = new Scratch(db);
  });

  beforeEach(async () => {
    f = await buildFolioWork(s);
  });

  afterAll(async () => {
    if (!s) return;
    for (const { work, toh } of catalogued.splice(0)) {
      const { error } = await s.db
        .from('work_toh')
        .delete()
        .eq('work_uuid', work)
        .eq('toh_clean', toh);
      if (error) console.warn(`cleanup work_toh: ${error.message}`);
    }
    await s.cleanup();
  });

  it('inserts, fills and empties in one call, keeping every field and toh', async () => {
    const res = await run(moveOps(f));
    expect(res.error).toBeUndefined();
    expect(res.success).toBe(true);

    const { data: passages } = await db
      .from('passages')
      .select('uuid, label, content, sort')
      .eq('work_uuid', f.work)
      .order('sort');
    expect(passages?.map((p) => p.uuid)).toEqual([expect.any(String), f.p11]);
    const head = passages?.[0];
    expect(head?.label ?? '').toBe('');
    expect(head?.content).toBe('');

    const rows = await select(
      db,
      'passage_annotations',
      'passage_uuid',
      [head?.uuid as string, f.p11],
      'uuid, passage_uuid, type, start, end, content, toh',
    );
    expect(
      rows.filter((r) => r['passage_uuid'] === f.p11).map((r) => r['type']),
    ).toEqual(['paragraph']);
    const moved = rows.filter((r) => r['passage_uuid'] === head?.uuid);
    expect(moved).toHaveLength(f.markers.length);
    for (const m of f.markers) {
      const row = moved.find((r) =>
        (r['content'] as { uuid?: string }[]).some((c) => c.uuid === m.entity),
      );
      expect(row).toMatchObject({ start: 0, end: 0, toh: m.toh });
      expect(contentSet(row?.['content'])).toEqual(
        contentSet([
          { uuid: m.entity },
          { type: 'folio' },
          { text: m.text },
          { same_work: true },
          { toh: m.toh },
        ]),
      );
    }
  });

  it('lists each removed marker and its re-added copy alike in a dry run, writing nothing', async () => {
    const before = await snapshotWork(db, f.work);
    const res = await run(moveOps(f), true);
    expect(res.success).toBe(true);
    expect(await snapshotWork(db, f.work)).toEqual(before);

    const changes = res.groups.find((g) => g.group === 'passages')?.changes;
    const passages =
      changes && 'passages' in changes ? changes.passages : undefined;
    expect(passages?.find((p) => p.action === 'insert')).toMatchObject({
      key: 'head',
      before: f.p11,
      label: '',
    });
    expect(passages?.filter((p) => p.action === 'insert')).toHaveLength(1);
    const added = passages?.flatMap((p) => p.added ?? []) ?? [];
    const removed = passages?.flatMap((p) => p.removed ?? []) ?? [];
    expect(added).toHaveLength(f.markers.length);
    expect(removed).toHaveLength(f.markers.length);
    for (const m of f.markers) {
      const out = removed.find((l) => l.uuid === m.uuid);
      expect(out).toEqual({
        passage: f.p11,
        uuid: m.uuid,
        kind: 'mention',
        start: 0,
        end: 0,
        toh: [m.toh],
        data: markerData(m),
      });
      const back = added.find((l) => l.data['entity'] === m.entity);
      expect(back).toEqual({ ...out, passage: 'head', uuid: undefined });
    }
  });

  it("writes nothing when one add names another work's toh", async () => {
    const other = await s.work();
    let stray = freshToh();
    while (stray === f.tohA || stray === f.tohB) stray = freshToh();
    const { error } = await db
      .from('work_toh')
      .insert({ work_uuid: other, toh_clean: stray });
    check(error, 'insert work_toh');
    catalogued.push({ work: other, toh: stray });

    const before = await snapshotWork(db, f.work);
    const ops = moveOps(f);
    (ops[1] as { toh: string[] }).toh = [stray];

    const res = await run(ops);
    expect(res.success).toBe(false);
    expect(res.error).toContain(stray);
    expect(await snapshotWork(db, f.work)).toEqual(before);
  });

  it('writes nothing when an op is refused after the insert and adds are planned', async () => {
    const before = await snapshotWork(db, f.work);
    const res = await run([
      ...moveOps(f),
      {
        op: 'add-annotation',
        passageUuid: f.p11,
        kind: 'span',
        start: 0,
        end: 4,
        text: 'Nope',
        data: { textStyle: 'emphasis' },
      },
    ]);
    expect(res.success).toBe(false);
    expect(await snapshotWork(db, f.work)).toEqual(before);
  });
});
