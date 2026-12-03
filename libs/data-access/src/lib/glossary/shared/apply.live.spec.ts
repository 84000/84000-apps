/**
 * @jest-environment node
 */
// Shared edits against a local Supabase: what apply_shared_save guards
// itself, and the authority update policy. Skipped unless DATA_ACCESS_LIVE=1,
// with SUPABASE_URL (local), SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY and
// SUPABASE_JWT_SECRET.
import {
  Scratch,
  describeLive,
  select,
  serviceClient,
  signedInClient,
} from '../../../live.fixture';
import type { DataClient } from '../../types';
import { applySharedEdits } from './apply';
import { planSharedEdits, type PlannedShared } from './plan';
import { readSharedState } from './read';
import type { SharedEditOp, SharedEditResult } from './types';

type Ok = Extract<SharedEditResult, { success: true }>;

describeLive('shared edits, live', () => {
  let db: DataClient;
  let editor: DataClient;
  let translator: DataClient;
  let s: Scratch;
  let work: string;
  let authority: string;
  let name: string;
  let root: string;

  beforeAll(async () => {
    db = serviceClient();
    editor = signedInClient('editor');
    translator = signedInClient('translator');
    s = new Scratch(db);
    work = await s.work();
    authority = await s.authority();
    name = await s.name({
      authorityUuid: authority,
      language: 'en',
      content: s.label('name'),
    });
    root = await s.row({
      workUuid: work,
      authorityUuid: authority,
      nameUuid: name,
    });
  });

  afterAll(async () => {
    await s?.cleanup();
  });

  const definitionOf = async (uuid: string) =>
    (await select(db, 'authorities', 'uuid', [uuid]))[0]['definition'];

  /** A real call's plan, as the planner makes it from what is stored now. */
  const planNow = async (op: SharedEditOp) => {
    const state = await readSharedState(db, [op.uuid], []);
    const dry = planSharedEdits([op], state);
    if ('reason' in dry) throw new Error(dry.error);
    return dry as PlannedShared;
  };

  it('counts a row with no edge as its own entry', async () => {
    const orphan = await s.row({
      workUuid: work,
      authorityUuid: authority,
      nameUuid: name,
      rootUuid: root,
    });
    await db.from('glossary_edges').delete().eq('child_uuid', orphan);

    const result = (await applySharedEdits({
      client: editor,
      ops: [
        { op: 'update-authority', uuid: authority, set: { definition: 'x' } },
      ],
      dryRun: true,
    })) as Ok;

    expect(
      result.ops[0].affected.works[0].entries.map((e) => e.uuid).sort(),
    ).toEqual([root, orphan].sort());
    await db.from('glossaries').delete().eq('uuid', orphan);
  });

  it('refuses, in the database, an entry that started using the row after the plan was read', async () => {
    const before = await definitionOf(authority);
    const planned = await planNow({
      op: 'update-authority',
      uuid: authority,
      set: { definition: 'Changed in the window.' },
    });
    const late = await s.row({
      workUuid: work,
      authorityUuid: authority,
      nameUuid: name,
    });

    const { error } = await editor.rpc('apply_shared_save', planned.plan);

    expect(error).toMatchObject({ code: 'PT409', hint: 'affected' });
    expect(error?.message).toContain(late);
    expect(await definitionOf(authority)).toBe(before);
    await db.from('glossary_edges').delete().eq('child_uuid', late);
    await db.from('glossaries').delete().eq('uuid', late);
  });

  it('refuses, in the database, a value that changed after the plan was read', async () => {
    const planned = await planNow({
      op: 'update-authority',
      uuid: authority,
      set: { definition: 'Planned.' },
    });
    await db
      .from('authorities')
      .update({ definition: 'Changed meanwhile.' })
      .eq('uuid', authority);

    const { error } = await editor.rpc('apply_shared_save', planned.plan);

    expect(error).toMatchObject({ code: 'PT409', hint: 'expected' });
    expect(await definitionOf(authority)).toBe('Changed meanwhile.');
  });

  it('writes the definition as sanitized and returns it as written', async () => {
    const stored = await definitionOf(authority);
    const dry = (await applySharedEdits({
      client: editor,
      ops: [
        {
          op: 'update-authority',
          uuid: authority,
          set: { definition: '<p>Safe<script>alert(1)</script></p>' },
        },
      ],
      dryRun: true,
    })) as Ok;

    const result = (await applySharedEdits({
      client: editor,
      ops: [
        {
          op: 'update-authority',
          uuid: authority,
          set: { definition: '<p>Safe<script>alert(1)</script></p>' },
          expect: { definition: stored as string },
          affected: dry.ops[0].affected,
        },
      ],
    })) as Ok;

    expect(result.success).toBe(true);
    expect(result.ops[0].after).toMatchObject({ definition: '<p>Safe</p>' });
    expect(await definitionOf(authority)).toBe('<p>Safe</p>');
  });

  it('keeps authorities closed to a direct update without editor.admin', async () => {
    const before = await definitionOf(authority);

    const { data, error } = await translator
      .from('authorities')
      .update({ definition: 'Direct.' })
      .eq('uuid', authority)
      .select('uuid');

    expect(error).toBeNull();
    expect(data).toEqual([]);
    expect(await definitionOf(authority)).toBe(before);
  });
});
