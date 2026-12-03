import {
  type DataClient,
  deletePolicy,
  listPolicies,
  listPolicyRevisions,
  readPolicy,
  readPolicyRevision,
  renamePolicy,
  restorePolicy,
  writePolicy,
} from '@eightyfourthousand/data-access';
import type { PolicySource } from './policy-source';

/** A failed read; thrown so it is never mistaken for an empty or missing result. */
export class PolicyReadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PolicyReadError';
  }
}

/**
 * A {@link PolicySource} over policy storage, acting as whoever `client` is
 * signed in as: row-level security decides what each call may do.
 *
 * `list`, `history`, `read` and `readRevision` throw a {@link PolicyReadError}
 * when storage fails; `read` and `readRevision` return `undefined` for a
 * policy or revision that is not there. Changes return their failures.
 */
export const createDataAccessPolicySource = (
  client: DataClient,
): PolicySource => ({
  list: async () => {
    const names = await listPolicies({ client });
    if (!names) throw new PolicyReadError('Could not list the policies.');
    return names;
  },

  read: async (name) => {
    const result = await readPolicy({ client, name });
    if (result.ok) return result.policy;
    if (result.reason === 'not-found') return undefined;
    throw new PolicyReadError(result.message);
  },

  write: ({ name, content, expectedVersion }) =>
    writePolicy({ client, name, content, expectedVersion }),

  history: async (name) => {
    const revisions = await listPolicyRevisions({ client, name });
    if (!revisions) {
      throw new PolicyReadError(`Could not list the revisions of ${name}.`);
    }
    return revisions;
  },

  readRevision: async (path) => {
    const result = await readPolicyRevision({ client, path });
    if (result.ok)
      return { revision: result.revision, content: result.content };
    if (result.reason === 'not-found') return undefined;
    throw new PolicyReadError(result.message);
  },

  restore: ({ name, revisionPath, expectedVersion }) =>
    restorePolicy({ client, name, revisionPath, expectedVersion }),

  delete: ({ name, expectedVersion }) =>
    deletePolicy({ client, name, expectedVersion }),

  rename: ({ from, to, expectedVersion }) =>
    renamePolicy({ client, from, to, expectedVersion }),
});
