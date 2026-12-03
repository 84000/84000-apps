import type { DataClient } from '../types';
import { planWorkMetadata } from './work-metadata';

const WORK = 'work-1';

type Failure = { message: string; code?: string };

/**
 * A client whose read finds the work and whose update answers with `failure`,
 * or throws it when `thrown`.
 */
const clientFailingUpdate = (failure: Failure, thrown = false) => {
  const answer = (value: unknown) => ({
    eq: () => answer(value),
    select: () => answer(value),
    then: (resolve: (v: unknown) => unknown) => resolve(value),
  });
  return {
    from: () => ({
      select: () =>
        answer({ data: [{ uuid: WORK, toh: 'toh1' }], error: null }),
      update: () => {
        if (thrown) throw new Error(failure.message);
        return answer({ data: null, error: failure });
      },
    }),
  } as unknown as DataClient;
};

const commitWith = async (failure: Failure, thrown = false) => {
  const plan = await planWorkMetadata({
    client: clientFailingUpdate(failure, thrown),
    workUuid: WORK,
    ops: [{ op: 'update-work', patch: { toh: 'toh2' } }],
  });
  if (!plan.ok) throw new Error(plan.error);
  return plan.commit();
};

describe('planWorkMetadata commit', () => {
  it('reports unknown when the connection was lost', async () => {
    expect(await commitWith({ message: 'gone', code: '08006' })).toEqual({
      applied: 'unknown',
      warnings: [],
      error: 'The save may have been applied: the work update failed: gone',
    });
  });

  it('reports unknown when the write threw', async () => {
    expect(await commitWith({ message: 'socket hang up' }, true)).toMatchObject(
      { applied: 'unknown' },
    );
  });

  it('reports not applied when Postgres rolled the write back', async () => {
    expect(await commitWith({ message: 'no', code: '42501' })).toEqual({
      applied: false,
      warnings: [],
      error: 'Nothing was saved: the work update failed: no',
    });
  });
});
