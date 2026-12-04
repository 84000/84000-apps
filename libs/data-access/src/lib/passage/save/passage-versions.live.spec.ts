/**
 * @jest-environment node
 */
// Passage versions against a local Supabase (DEV-845): a save is refused when
// a passage changed since the caller read it, whatever wrote the change and
// however the saves overlap. Live (see live.fixture.ts and live-sql.fixture.ts,
// which also needs DB_URL): creates its own work and deletes it in afterAll.
import {
  Scratch,
  check,
  describeLive,
  select,
  serviceClient,
  signedInClient,
  uid,
} from '../../../live.fixture';
import { HeldTx, settlesWithin, sleep, sql } from '../../../live-sql.fixture';
import { createGlossaryEntry, deleteGlossaryEntry } from '../../glossary/entry';
import type { DataClient, Passage } from '../../types';
import { savePassagesWithDeletions } from './save-passages';
import type { ExpectedVersions } from './types';

jest.setTimeout(120_000);

/** Long enough for a save to reach its row lock and wait there. */
const WAIT_MS = 1200;
const EDITED = ' (edited elsewhere)';

type Stored = {
  work_uuid: string;
  content: string;
  label: string;
  sort: number;
  type: string;
  version: number;
};

describeLive('passage versions', () => {
  let db: DataClient;
  let editor: DataClient;
  let s: Scratch;
  let work: string;

  beforeAll(async () => {
    db = serviceClient();
    editor = signedInClient('editor');
    s = new Scratch(db);
    work = await s.work();
  });

  afterEach(() => HeldTx.releaseAll());

  afterAll(async () => {
    await HeldTx.releaseAll();
    if (s) {
      await s.cleanup();
      expect(await select(db, 'passages', 'work_uuid', [...s.works])).toEqual(
        [],
      );
    }
  });

  const stored = async (uuid: string): Promise<Stored | undefined> => {
    const { data, error } = await db
      .from('passages')
      .select('work_uuid, content, label, sort, type, version')
      .eq('uuid', uuid)
      .maybeSingle();
    check(error, `read passage ${uuid}`);
    return (data ?? undefined) as Stored | undefined;
  };
  const contentOf = async (uuid: string) => (await stored(uuid))?.content;
  const versionOf = async (uuid: string) => (await stored(uuid))?.version;

  /** The stored passage as a save takes it, with new content. */
  const asSaved = async (uuid: string, content: string): Promise<Passage> => {
    const row = await stored(uuid);
    if (!row) throw new Error(`passage ${uuid} does not exist`);
    return {
      uuid,
      workUuid: row.work_uuid,
      content,
      label: row.label,
      sort: row.sort,
      type: row.type as Passage['type'],
      annotations: [],
    };
  };

  /** A passage the save has to insert. */
  const newPassage = (uuid: string, label: string, sort: number): Passage => ({
    uuid,
    workUuid: work,
    content: 'brand new',
    label,
    sort,
    type: 'translation',
    annotations: [],
  });

  const save = (args: {
    passages: Passage[];
    expectedVersions: ExpectedVersions;
  }) => savePassagesWithDeletions({ client: editor, ...args });

  const saveContent = async (
    uuid: string,
    content: string,
    expected: number | null,
  ) =>
    save({
      passages: [await asSaved(uuid, content)],
      expectedVersions: { [uuid]: expected },
    });

  /** A stored passage and the version it is at. */
  const fresh = async () => {
    const uuid = await s.passage(work);
    return { uuid, v: (await versionOf(uuid)) as number };
  };

  const expectConflict = (
    res: Awaited<ReturnType<typeof save>>,
    ...uuids: string[]
  ) => {
    expect(res.success).toBe(false);
    expect(res.outcomeUnknown).toBeFalsy();
    expect([...(res.conflict?.passageUuids ?? [])].sort()).toEqual(
      [...uuids].sort(),
    );
  };

  const editElsewhere = (uuid: string) =>
    sql(
      `update public.passages set content = content || '${EDITED}' where uuid = '${uuid}'`,
    );

  const insertAnnotationSql = (passageUuid: string, uuid: string) =>
    `insert into public.passage_annotations (uuid, passage_uuid, type, start, "end", content, toh) values ('${uuid}', '${passageUuid}', 'span', 0, 3, '[{"textStyle":"emphasis"}]'::jsonb, null)`;

  const annotationCount = (passageUuid: string) =>
    Number(
      sql(
        `select count(*) from public.passage_annotations where passage_uuid = '${passageUuid}'`,
      ).trim(),
    );

  describe('overlapping saves', () => {
    it.each([1, 2, 3, 4, 5])(
      'round %i: two saves that expect the same version, sent together, give one applied save and one conflict',
      async () => {
        const p = await fresh();
        const [a, b] = await Promise.all([
          saveContent(p.uuid, 'from A', p.v),
          saveContent(p.uuid, 'from B', p.v),
        ]);

        const applied = [a, b].filter((r) => r.success);
        const refused = [a, b].filter(
          (r) =>
            !r.success &&
            !r.outcomeUnknown &&
            r.conflict?.passageUuids.join() === p.uuid,
        );
        expect(applied).toHaveLength(1);
        expect(refused).toHaveLength(1);
        expect(await contentOf(p.uuid)).toBe(a.success ? 'from A' : 'from B');
        expect(applied[0].versions).toEqual([
          { uuid: p.uuid, before: p.v, after: await versionOf(p.uuid) },
        ]);
      },
    );

    it('two simultaneous inserts of one new passage, both expecting absence, give one applied save and one conflict', async () => {
      const uuid = uid();
      const insert = (content: string) =>
        save({
          passages: [{ ...newPassage(uuid, 'sim-ins', 7000), content }],
          expectedVersions: { [uuid]: null },
        });

      const [a, b] = await Promise.all([insert('from A'), insert('from B')]);

      expect([a, b].filter((r) => r.success)).toHaveLength(1);
      const refused = [a, b].find((r) => !r.success);
      expectConflict(refused as typeof a, uuid);
    });

    it('a save waiting behind an uncommitted write sees it and conflicts', async () => {
      const p = await fresh();
      const held = await HeldTx.begin(
        `update public.passages set content = content || ' (held)' where uuid = '${p.uuid}'`,
      );

      const running = saveContent(p.uuid, 'mine', p.v);
      expect(await settlesWithin(running, WAIT_MS)).toBe(false);
      await held.commit();

      expectConflict(await running, p.uuid);
      expect(await contentOf(p.uuid)).toBe('scratch (held)');
    });

    it('a save waiting behind a write that rolls back applies, because nothing changed', async () => {
      const p = await fresh();
      const held = await HeldTx.begin(
        `update public.passages set content = content || ' (held)' where uuid = '${p.uuid}'`,
      );

      const running = saveContent(p.uuid, 'mine', p.v);
      expect(await settlesWithin(running, WAIT_MS)).toBe(false);
      await held.rollback();

      expect((await running).success).toBe(true);
      expect(await contentOf(p.uuid)).toBe('mine');
    });

    it('a save waiting behind an uncommitted annotation insert conflicts once it commits', async () => {
      const p = await fresh();
      const held = await HeldTx.begin(insertAnnotationSql(p.uuid, uid()));

      const running = saveContent(p.uuid, 'mine', p.v);
      // Whether it waits or not, it must not be applied once the annotation is.
      await sleep(WAIT_MS);
      await held.commit();

      expectConflict(await running, p.uuid);
      expect(await contentOf(p.uuid)).toBe('scratch');
      expect(annotationCount(p.uuid)).toBe(1);
    });

    it('a resend while the first save is still running waits for it, then is refused and applies nothing', async () => {
      const p = await fresh();
      // A held update stands for the first save: it has the row and has not answered.
      const first = await HeldTx.begin(
        `update public.passages set content = 'first save' where uuid = '${p.uuid}'`,
      );

      const resend = saveContent(p.uuid, 'resent', p.v);
      expect(await settlesWithin(resend, WAIT_MS)).toBe(false);
      await first.commit();

      expectConflict(await resend, p.uuid);
      expect(await contentOf(p.uuid)).toBe('first save');
    });

    it('a save that inserts a passage another transaction inserted while it waited is a conflict, not a permission failure', async () => {
      const p = await fresh();
      const inserted = uid();
      // Another save, still open: it has inserted a passage and changed `p`.
      const held = await HeldTx.begin(
        `insert into public.passages (uuid, work_uuid, label, sort, type, content) values ('${inserted}', '${work}', 'raced', 7200, 'translation', 'held insert'); update public.passages set content = 'held edit' where uuid = '${p.uuid}'`,
      );

      const running = save({
        passages: [
          newPassage(inserted, 'raced', 7200),
          await asSaved(p.uuid, 'mine'),
        ],
        expectedVersions: { [inserted]: null, [p.uuid]: p.v },
      });
      expect(await settlesWithin(running, WAIT_MS)).toBe(false);
      await held.commit();
      const res = await running;

      expect(res.success).toBe(false);
      expect(res.outcomeUnknown).toBeFalsy();
      expect(res.conflict?.passageUuids).toContain(p.uuid);
      expect(res.error ?? '').not.toMatch(/may not lock|permission/i);
      expect(await contentOf(p.uuid)).toBe('held edit');
      expect(await contentOf(inserted)).toBe('held insert');
    });
  });

  describe('what changes a version', () => {
    it.each([
      ['inserted', false, (p: string, a: string) => insertAnnotationSql(p, a)],
      [
        'changed',
        true,
        (_p: string, a: string) =>
          `update public.passage_annotations set "end" = 4 where uuid = '${a}'`,
      ],
      [
        'deleted',
        true,
        (_p: string, a: string) =>
          `delete from public.passage_annotations where uuid = '${a}'`,
      ],
    ])(
      'a save is refused when only an annotation was %s since the version was read',
      async (_what, storedBefore, act) => {
        const p = await fresh();
        const a = uid();
        if (storedBefore) sql(insertAnnotationSql(p.uuid, a));
        const v = (await versionOf(p.uuid)) as number;

        sql(act(p.uuid, a));
        expect(await versionOf(p.uuid)).not.toBe(v);

        const res = await saveContent(p.uuid, 'mine', v);

        expectConflict(res, p.uuid);
        expect(await contentOf(p.uuid)).toBe('scratch');
      },
    );

    it('a save is refused after apply_glossary_save removed a glossary instance from the passage', async () => {
      const authority = await s.authority();
      const created = await createGlossaryEntry({
        client: db,
        workUuid: work,
        entry: {
          uuid: uid(),
          authorityUuid: authority,
          names: [
            {
              language: 'en',
              content: 'version probe',
              contentTransformed: null,
              termType: null,
              attestation: null,
            },
          ],
        },
      } as never);
      if (!created.success) throw new Error(created.error);
      const entryUuid = created.entries[0].uuid;
      const p = await s.passage(work);
      await s.annotation(p, entryUuid);
      const v = (await versionOf(p)) as number;

      const deleted = await deleteGlossaryEntry({
        client: db,
        workUuid: work,
        uuid: entryUuid,
      });
      expect(deleted.success).toBe(true);
      expect(annotationCount(p)).toBe(0);
      expect(await versionOf(p)).not.toBe(v);

      expectConflict(await saveContent(p, 'mine', v), p);
      expect(await contentOf(p)).toBe('scratch');
    });

    it('a sort-only change does not change the version, so a save that expects it still applies', async () => {
      const p = await fresh();
      sql(
        `update public.passages set sort = sort + 1000 where uuid = '${p.uuid}'`,
      );
      expect(await versionOf(p.uuid)).toBe(p.v);

      const res = await saveContent(p.uuid, 'mine', p.v);

      expect(res.success).toBe(true);
      expect(await contentOf(p.uuid)).toBe('mine');
    });

    it('a passage deleted and inserted again under the same uuid does not repeat a version', async () => {
      const p = await fresh();
      sql(
        `delete from public.passages where uuid = '${p.uuid}'; insert into public.passages (uuid, work_uuid, label, sort, type, content) values ('${p.uuid}', '${work}', 'again', 9999, 'translation', 'scratch')`,
      );
      expect(await versionOf(p.uuid)).not.toBe(p.v);

      expectConflict(await saveContent(p.uuid, 'mine', p.v), p.uuid);
      expect(await contentOf(p.uuid)).toBe('scratch');
    });
  });

  describe('apply_passage_save', () => {
    const rowOf = async (uuid: string, content: string) => {
      const row = await stored(uuid);
      return {
        uuid,
        work_uuid: row?.work_uuid,
        content,
        label: row?.label,
        sort: row?.sort,
        type: row?.type,
        xmlId: null,
        parent: null,
        toh: null,
      };
    };
    const call = (args: Record<string, unknown>) =>
      editor.rpc('apply_passage_save', args as never);

    it('raises PT409 with the conflicting uuids in its details, and writes nothing', async () => {
      const stale = await fresh();
      const current = await fresh();
      editElsewhere(stale.uuid);

      const { data, error } = await call({
        p_passages: [
          await rowOf(stale.uuid, 'mine 1'),
          await rowOf(current.uuid, 'mine 2'),
        ],
        p_expected: [
          { uuid: stale.uuid, version: stale.v },
          { uuid: current.uuid, version: current.v },
        ],
      });

      expect(data).toBeNull();
      expect(error?.code).toBe('PT409');
      const details =
        typeof error?.details === 'string'
          ? JSON.parse(error.details)
          : error?.details;
      expect(details).toEqual([stale.uuid]);
      expect(await contentOf(current.uuid)).toBe('scratch');
    });

    it('still takes the five-argument call, and null or empty expected versions mean no check', async () => {
      // Clients deployed before the versions existed send neither.
      for (const extra of [{}, { p_expected: null }, { p_expected: [] }]) {
        const p = await fresh();
        editElsewhere(p.uuid);

        const { error } = await call({
          p_passages: [await rowOf(p.uuid, 'mine')],
          ...extra,
        });

        expect(error).toBeNull();
        expect(await contentOf(p.uuid)).toBe('mine');
      }
    });
  });
});
