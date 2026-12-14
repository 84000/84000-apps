import type { DataClient } from '../types';
import { checkEditTohs } from './edit-tohs';
import type { PassageEdit } from './edits';

const clientWith = (tohs: string[]) => {
  const from = jest.fn(() => ({
    select: () => ({
      eq: async () => ({
        data: tohs.map((toh_clean) => ({ toh_clean })),
        error: null,
      }),
    }),
  }));
  return { client: { from } as unknown as DataClient, from };
};

const add = (toh?: string[]): PassageEdit => ({
  op: 'add-annotation',
  passageUuid: 'p1',
  kind: 'mention',
  start: 0,
  data: { entity: 'f1', linkType: 'folio' },
  ...(toh ? { toh } : {}),
});

describe('checkEditTohs', () => {
  it("accepts the work's tohs as stored", async () => {
    const { client } = clientWith(['toh772', 'toh907']);
    await expect(
      checkEditTohs({ client, workUuid: 'w', edits: [add(['toh907'])] }),
    ).resolves.toBeUndefined();
  });

  it('reads nothing when no add names a toh', async () => {
    const { client, from } = clientWith([]);
    await expect(
      checkEditTohs({ client, workUuid: 'w', edits: [add(), add([])] }),
    ).resolves.toBeUndefined();
    expect(from).not.toHaveBeenCalled();
  });

  it.each(['toh773', 'Toh 772'])('refuses %s, naming it', async (toh) => {
    const { client } = clientWith(['toh772', 'toh907']);
    const error = await checkEditTohs({
      client,
      workUuid: 'w',
      edits: [add(['toh772', toh])],
    });
    expect(error).toContain(JSON.stringify(toh));
    expect(error).not.toContain('"toh772"');
  });
});
