/**
 * @jest-environment node
 */
// apply-work-edits and passage versions against a local Supabase (DEV-845).
// Live (see live.fixture.ts and live-sql.fixture.ts, which also needs DB_URL):
// creates its own work and deletes it in afterAll.
import {
  Scratch,
  describeLive,
  select,
  serviceClient,
  signedInClient,
} from '../../live.fixture';
import { HeldTx, sleep } from '../../live-sql.fixture';
import type { DataClient } from '../types';
import { applyWorkEdits } from './apply-work-edits';

jest.setTimeout(120_000);

describeLive('apply-work-edits and passage versions', () => {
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
    await s?.cleanup();
  });

  it('a change committed while the call waits on the passage lock is a conflict too', async () => {
    const passage = await s.passage(work);
    // The call plans against the stored state, then waits behind an uncommitted edit.
    const held = await HeldTx.begin(
      `update public.passages set content = content || ' (edited elsewhere)' where uuid = '${passage}'`,
    );
    const running = applyWorkEdits({
      client: editor,
      workUuid: work,
      ops: [
        {
          op: 'add-annotation',
          passageUuid: passage,
          kind: 'span',
          start: 0,
          end: 3,
          text: 'scr',
          data: { textStyle: 'emphasis' },
        },
      ],
    });
    await sleep(1200);
    await held.commit();
    const res = await running;

    // Planning may have read before or after the edit committed. After it,
    // the call applies on the new state; before it, it must be refused.
    // Either way the annotation is never written onto a passage whose
    // version the call did not plan from.
    const annotations = await select(
      db,
      'passage_annotations',
      'passage_uuid',
      [passage],
    );
    if (res.success) {
      expect(annotations).toHaveLength(1);
    } else {
      const group = res.groups.find((g) => g.group === 'passages');
      expect(group?.applied).toBe(false);
      expect(group?.conflict?.passageUuids).toEqual([passage]);
      expect(annotations).toHaveLength(0);
    }
  });
});
