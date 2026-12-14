/**
 * A tick that reaches the snapshot phase writes the version's notes and publisher from the
 * job row, whichever tick that is. Large works reach it on a later tick than the one that
 * started the job, and only the first tick is handed the request's arguments.
 */

import type { DataClient } from '@eightyfourthousand/data-access';
import { tickJob } from './tick';

type RpcCall = { name: string; args: Record<string, unknown> };

const jobRow = (overrides: Record<string, unknown> = {}) => ({
  uuid: 'job-1',
  work_uuid: 'work-1',
  version_uuid: null,
  version: null,
  status: 'running',
  phase: 'snapshot',
  cursor: {},
  chunks: [],
  files: [],
  counts: {},
  warnings: [],
  errors: [],
  error: null,
  attempts: 2,
  notes: 'Corrected the colophon.',
  requested_by: 'user-1',
  created_at: '2026-12-14T00:00:00Z',
  updated_at: '2026-12-14T00:00:00Z',
  finished_at: null,
  ...overrides,
});

/**
 * A DataClient holding one job row. `claim_publish_job` hands the row back, table reads
 * answer from fixed rows, and `snapshot_work_version` is recorded so the test can read the
 * arguments the version was created with.
 */
const createClient = (row: Record<string, unknown>) => {
  const rpcCalls: RpcCall[] = [];

  const tables: Record<string, unknown> = {
    works: {
      uuid: 'work-1',
      toh: 'toh8',
      title: 'A large work',
      publicationVersion: '1.0.0',
      published_version_uuid: null,
    },
    work_versions: [{ version: '1.0.0' }],
    publish_jobs: row,
  };

  const builder = (table: string) => {
    const data = tables[table] ?? null;
    const chain: Record<string, unknown> = {};
    for (const method of ['select', 'update', 'eq', 'in', 'order', 'range']) {
      chain[method] = () => chain;
    }
    chain['maybeSingle'] = async () => ({ data, error: null });
    chain['then'] = (
      resolve: (value: unknown) => unknown,
      reject: (reason: unknown) => unknown,
    ) => Promise.resolve({ data, error: null }).then(resolve, reject);
    return chain;
  };

  const client = {
    rpc: jest.fn(async (name: string, args: Record<string, unknown>) => {
      rpcCalls.push({ name, args });
      if (name === 'claim_publish_job') {
        return { data: row, error: null };
      }
      if (name === 'snapshot_work_version') {
        return { data: { toh: 'toh8', counts: {} }, error: null };
      }
      return { data: null, error: null };
    }),
    from: jest.fn((table: string) => builder(table)),
  };

  const snapshotArgs = () =>
    rpcCalls.filter((call) => call.name === 'snapshot_work_version');

  return { client: client as unknown as DataClient, snapshotArgs };
};

describe('tickJob', () => {
  it("writes the job's notes and requester onto the version when a later tick runs the snapshot phase", async () => {
    const { client, snapshotArgs } = createClient(jobRow());

    // A continuation tick: called with the job uuid alone, as advancePublishJob, the
    // after() continuation, and the CLI driver all call it.
    const result = await tickJob({
      client,
      jobUuid: 'job-1',
      budgetMs: 0,
      newUuid: () => 'version-1',
    });

    expect(result.advanced).toEqual(['snapshot']);
    expect(snapshotArgs()).toHaveLength(1);
    expect(snapshotArgs()[0].args).toMatchObject({
      p_version_uuid: 'version-1',
      p_notes: 'Corrected the colophon.',
      p_published_by: 'user-1',
    });
  });

  it('writes null notes and publisher when the job has none', async () => {
    const { client, snapshotArgs } = createClient(
      jobRow({ notes: null, requested_by: null }),
    );

    await tickJob({ client, jobUuid: 'job-1', budgetMs: 0 });

    expect(snapshotArgs()[0].args).toMatchObject({
      p_notes: null,
      p_published_by: null,
    });
  });
});
