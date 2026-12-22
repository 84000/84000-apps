/**
 * @jest-environment node
 */
// Labels a save is told to store, against a local Supabase. Live (see
// live.fixture.ts): creates its own work and deletes it in afterAll.
import {
  Scratch,
  check,
  describeLive,
  serviceClient,
  signedInClient,
  uid,
} from '../../../live.fixture';
import type { DataClient, Passage } from '../../types';
import { savePassagesWithDeletions } from './save-passages';

jest.setTimeout(120_000);

describeLive('relabels', () => {
  let db: DataClient;
  let editor: DataClient;
  let s: Scratch;
  let work: string;
  let ids: string[];

  const seed = async (labels: string[]) => {
    work = await s.work();
    ids = labels.map(() => uid());
    const { error } = await db.from('passages').insert(
      labels.map((label, i) => ({
        uuid: ids[i],
        work_uuid: work,
        content: `text ${i}`,
        label,
        sort: 10 * (i + 1),
        type: 'translation',
      })),
    );
    check(error, 'seed passages');
  };

  const stored = async () => {
    const { data, error } = await db
      .from('passages')
      .select('uuid, label')
      .eq('work_uuid', work)
      .order('sort');
    check(error, 'read labels');
    return (data ?? []) as { uuid: string; label: string }[];
  };
  const labels = async () => (await stored()).map((row) => row.label);

  const passage = (over: Partial<Passage>): Passage => ({
    uuid: uid(),
    workUuid: work,
    content: 'new',
    label: '1.2',
    sort: 11,
    type: 'translation',
    annotations: [],
    ...over,
  });

  beforeAll(() => {
    db = serviceClient();
    editor = signedInClient('editor');
    s = new Scratch(db);
  });
  afterAll(() => s?.cleanup());
  beforeEach(() => seed(['1.1', '1.3', '1.4', '1.4', '1.5']));

  it('stores labels on passages it does not otherwise write', async () => {
    const result = await savePassagesWithDeletions({
      client: editor,
      passages: [],
      relabels: [
        { uuid: ids[1], label: '1.2', from: ['1.3'] },
        { uuid: ids[2], label: '1.3', from: ['1.4'] },
      ],
    });
    expect(result).toMatchObject({ success: true, savedCount: 0 });
    expect(await labels()).toEqual(['1.1', '1.2', '1.3', '1.4', '1.5']);
    expect(result.versions?.map(({ uuid }) => uuid).sort()).toEqual(
      [ids[1], ids[2]].sort(),
    );
  });

  // Added to the renumbered series, the server's own walk would stop at the
  // stored 1.4 and leave the two after it on the numbers they had.
  it('keeps the labels it is given beside a new passage', async () => {
    const added = passage({});
    const result = await savePassagesWithDeletions({
      client: editor,
      passages: [added],
      anchors: { [added.uuid]: { after: ids[0] } },
      relabels: [
        { uuid: ids[3], label: '1.5', from: ['1.4'] },
        { uuid: ids[4], label: '1.6', from: ['1.5'] },
        { uuid: ids[2], label: '1.4', from: ['1.4'] },
      ],
    });
    expect(result.success).toBe(true);
    expect(await labels()).toEqual(['1.1', '1.2', '1.3', '1.4', '1.5', '1.6']);
  });

  it('keeps the labels it is given beside a delete', async () => {
    const result = await savePassagesWithDeletions({
      client: editor,
      passages: [],
      deletedUuids: [ids[0]],
      relabels: ['1.1', '1.2', '1.3', '1.4'].map((label, i) => ({
        uuid: ids[i + 1],
        label,
      })),
    });
    expect(result.success).toBe(true);
    expect(await labels()).toEqual(['1.1', '1.2', '1.3', '1.4']);
  });

  it('refuses the whole save when a label changed since', async () => {
    const before = await stored();
    const result = await savePassagesWithDeletions({
      client: editor,
      passages: [passage({ uuid: ids[0], label: '1.1', content: 'edited' })],
      relabels: [
        { uuid: ids[1], label: '1.2', from: ['1.3'] },
        { uuid: ids[2], label: '1.3', from: ['1.9'] },
      ],
    });
    expect(result.success).toBe(false);
    expect(result.conflict?.passageUuids).toEqual([ids[2]]);
    expect(await stored()).toEqual(before);
    const { data } = await db
      .from('passages')
      .select('content')
      .eq('uuid', ids[0])
      .single();
    expect(data?.content).toBe('text 0');
  });

  it('refuses one deleted since', async () => {
    const gone = uid();
    const refused = await savePassagesWithDeletions({
      client: editor,
      passages: [],
      relabels: [{ uuid: gone, label: '1.2' }],
    });
    expect(refused.conflict?.passageUuids).toEqual([gone]);
  });

  it('takes one already relabelled only when it may have been', async () => {
    const relabel = (from: string[]) =>
      savePassagesWithDeletions({
        client: editor,
        passages: [],
        relabels: [{ uuid: ids[1], label: '1.3', from }],
      });
    expect((await relabel(['1.7'])).conflict?.passageUuids).toEqual([ids[1]]);
    expect((await relabel(['1.7', '1.3'])).success).toBe(true);
  });

  // The server's plan for the delete would give the last passage 1.4.
  it('stores the label it is given for a passage it also saves', async () => {
    const result = await savePassagesWithDeletions({
      client: editor,
      passages: [passage({ uuid: ids[4], label: '1.2', sort: 50 })],
      deletedUuids: [ids[1], ids[2], ids[3]],
      relabels: [{ uuid: ids[4], label: '1.2', from: ['1.5'] }],
    });
    expect(result.success).toBe(true);
    expect(await labels()).toEqual(['1.1', '1.2']);
  });

  it('stores the label it is given for a new passage', async () => {
    const added = passage({ label: '1.7' });
    const result = await savePassagesWithDeletions({
      client: editor,
      passages: [added],
      anchors: { [added.uuid]: { after: ids[4] } },
      relabels: [{ uuid: added.uuid, label: '1.7' }],
    });
    expect(result.success).toBe(true);
    expect((await labels()).at(-1)).toBe('1.7');
  });

  it('checks the label of a passage it also saves', async () => {
    const save = (from: string[]) =>
      savePassagesWithDeletions({
        client: editor,
        passages: [passage({ uuid: ids[1], label: '1.2', sort: 20 })],
        relabels: [{ uuid: ids[1], label: '1.2', from }],
      });
    expect((await save(['1.9'])).conflict?.passageUuids).toEqual([ids[1]]);
    expect((await save(['1.3'])).success).toBe(true);
    expect((await labels())[1]).toBe('1.2');
  });

  it('rejects a passage both deleted and relabelled', async () => {
    const result = await savePassagesWithDeletions({
      client: editor,
      passages: [],
      deletedUuids: [ids[0]],
      relabels: [{ uuid: ids[0], label: '1.2' }],
    });
    expect(result.error).toMatch(/relabelled more than once or also deleted/);
  });
});
