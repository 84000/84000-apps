/**
 * @jest-environment node
 */
import * as dataAccess from '@eightyfourthousand/data-access';
import {
  createDataAccessPolicySource,
  PolicyReadError,
} from './data-access-policy-source';

jest.mock('@eightyfourthousand/data-access', () => ({
  listPolicies: jest.fn(),
  readPolicy: jest.fn(),
  writePolicy: jest.fn(),
  listPolicyRevisions: jest.fn(),
  readPolicyRevision: jest.fn(),
  restorePolicy: jest.fn(),
  deletePolicy: jest.fn(),
  renamePolicy: jest.fn(),
}));

const mocked = dataAccess as jest.Mocked<typeof dataAccess>;
const client = {} as dataAccess.DataClient;
const source = createDataAccessPolicySource(client);
const doc = { name: 'a/b', content: 'text', version: 'v1' };
const revision = {
  name: 'a/b',
  path: 'archive/a/b.md/20260101T000000Z.md',
  archivedAt: '2026-01-01T00:00:00.000Z',
};

describe('createDataAccessPolicySource', () => {
  beforeEach(() => jest.resetAllMocks());

  it('lists the policies, and throws when the listing fails', async () => {
    mocked.listPolicies.mockResolvedValueOnce(['a/b']);
    await expect(source.list()).resolves.toEqual(['a/b']);
    expect(mocked.listPolicies).toHaveBeenCalledWith({ client });

    mocked.listPolicies.mockResolvedValueOnce(undefined);
    await expect(source.list()).rejects.toBeInstanceOf(PolicyReadError);
  });

  it('reads a policy, missing as undefined and a failure as a throw', async () => {
    mocked.readPolicy.mockResolvedValueOnce({ ok: true, policy: doc });
    await expect(source.read('a/b')).resolves.toEqual(doc);

    mocked.readPolicy.mockResolvedValueOnce({ ok: false, reason: 'not-found' });
    await expect(source.read('a/b')).resolves.toBeUndefined();

    mocked.readPolicy.mockResolvedValueOnce({
      ok: false,
      reason: 'error',
      message: 'storage down',
    });
    await expect(source.read('a/b')).rejects.toThrow('storage down');
  });

  it('lists history, and throws rather than report an empty one', async () => {
    mocked.listPolicyRevisions.mockResolvedValueOnce([revision]);
    await expect(source.history('a/b')).resolves.toEqual([revision]);

    mocked.listPolicyRevisions.mockResolvedValueOnce(undefined);
    await expect(source.history('a/b')).rejects.toBeInstanceOf(PolicyReadError);
  });

  it('reads a revision, missing as undefined and a failure as a throw', async () => {
    mocked.readPolicyRevision.mockResolvedValueOnce({
      ok: true,
      revision,
      content: 'old',
    });
    await expect(source.readRevision(revision.path)).resolves.toEqual({
      revision,
      content: 'old',
    });

    mocked.readPolicyRevision.mockResolvedValueOnce({
      ok: false,
      reason: 'not-found',
    });
    await expect(source.readRevision(revision.path)).resolves.toBeUndefined();

    mocked.readPolicyRevision.mockResolvedValueOnce({
      ok: false,
      reason: 'error',
      message: 'storage down',
    });
    await expect(source.readRevision(revision.path)).rejects.toThrow(
      'storage down',
    );
  });

  it('passes changes and their expected version through, failures included', async () => {
    const conflict = { ok: false, reason: 'conflict', current: doc } as const;
    mocked.writePolicy.mockResolvedValueOnce(conflict);
    await expect(
      source.write({ name: 'a/b', content: 'new', expectedVersion: 'v0' }),
    ).resolves.toEqual(conflict);
    expect(mocked.writePolicy).toHaveBeenCalledWith({
      client,
      name: 'a/b',
      content: 'new',
      expectedVersion: 'v0',
    });

    const forbidden = { ok: false, reason: 'forbidden' } as const;
    mocked.restorePolicy.mockResolvedValueOnce(forbidden);
    await expect(
      source.restore({
        name: 'a/b',
        revisionPath: revision.path,
        expectedVersion: 'v1',
      }),
    ).resolves.toEqual(forbidden);
    expect(mocked.restorePolicy).toHaveBeenCalledWith({
      client,
      name: 'a/b',
      revisionPath: revision.path,
      expectedVersion: 'v1',
    });

    mocked.deletePolicy.mockResolvedValueOnce({
      ok: true,
      archivedPath: revision.path,
    });
    await expect(
      source.delete({ name: 'a/b', expectedVersion: 'v1' }),
    ).resolves.toEqual({ ok: true, archivedPath: revision.path });
    expect(mocked.deletePolicy).toHaveBeenCalledWith({
      client,
      name: 'a/b',
      expectedVersion: 'v1',
    });

    const exists = { ok: false, reason: 'exists' } as const;
    mocked.renamePolicy.mockResolvedValueOnce(exists);
    await expect(
      source.rename({ from: 'a/b', to: 'a/c', expectedVersion: 'v1' }),
    ).resolves.toEqual(exists);
    expect(mocked.renamePolicy).toHaveBeenCalledWith({
      client,
      from: 'a/b',
      to: 'a/c',
      expectedVersion: 'v1',
    });
  });
});
