import { loadFilesSync } from '@graphql-tools/load-files';
import { mergeTypeDefs } from '@graphql-tools/merge';
import { makeExecutableSchema } from '@graphql-tools/schema';
import { graphql, print, type DocumentNode } from 'graphql';
import { join } from 'node:path';

import {
  getGlossaryDefinitions,
  replaceInGlossaryDefinitions,
} from '@eightyfourthousand/client-graphql';
import type { GraphQLContext } from '../../context';
import { resolvers } from '../../resolvers';

// The client's documents, run as written through the real schema and
// resolvers, with the data layer mocked.

jest.mock('@eightyfourthousand/lib-editing', () => ({
  blockFromPassage: () => null,
}));
jest.mock('@eightyfourthousand/data-access', () => ({
  ...jest.requireActual('@eightyfourthousand/data-access'),
  getWorkGlossaryDefinitions: jest.fn(),
  replaceInGlossaryDefinitions: jest.fn(),
  hasPermission: jest.fn(),
}));

const dataAccess = jest.requireMock('@eightyfourthousand/data-access') as {
  getWorkGlossaryDefinitions: jest.Mock;
  replaceInGlossaryDefinitions: jest.Mock;
  hasPermission: jest.Mock;
};

const schema = makeExecutableSchema({
  typeDefs: mergeTypeDefs(
    loadFilesSync(join(__dirname, '..'), {
      extensions: ['graphql'],
      recursive: true,
    }),
  ),
  resolvers,
});

/** Sends a client function's own document and variables to the schema. */
const client = (source: 'draft' | 'published' = 'draft') =>
  ({
    request: async (
      document: string | DocumentNode,
      variables: Record<string, unknown>,
    ) => {
      const result = await graphql({
        schema,
        source: typeof document === 'string' ? document : print(document),
        variableValues: variables,
        contextValue: {
          source,
          supabase: { marker: 'client' },
          session: { userId: 'u1', email: '', claims: { role: 'editor' } },
        } as unknown as GraphQLContext,
      });
      if (result.errors) throw result.errors[0];
      return result.data;
    },
  }) as never;

const definition = { uuid: 'e-1', name: 'sage', definition: '<p>A sage.</p>' };

beforeEach(() => {
  jest.resetAllMocks();
  dataAccess.hasPermission.mockResolvedValue(true);
});

describe('glossaryDefinitions', () => {
  it('answers the editor', async () => {
    dataAccess.getWorkGlossaryDefinitions.mockResolvedValue([definition]);

    expect(
      await getGlossaryDefinitions({ client: client(), workUuid: 'w-1' }),
    ).toEqual([definition]);
    expect(dataAccess.getWorkGlossaryDefinitions).toHaveBeenCalledWith({
      client: { marker: 'client' },
      workUuid: 'w-1',
    });
  });

  it('answers null to a published-content request, reading nothing', async () => {
    expect(
      await getGlossaryDefinitions({
        client: client('published'),
        workUuid: 'w-1',
      }),
    ).toBeNull();
    expect(dataAccess.getWorkGlossaryDefinitions).not.toHaveBeenCalled();
  });
});

describe('replaceInGlossaryDefinitions', () => {
  const replace = () =>
    replaceInGlossaryDefinitions({
      client: client(),
      workUuid: 'w-1',
      searchText: 'sage',
      replaceText: 'seer',
      occurrence: { entryUuid: 'e-1', start: 3, definition: '<p>A sage.</p>' },
    });

  it('passes the replace on and answers with the entries written', async () => {
    const entries = [{ uuid: 'e-1', definition: '<p>A seer.</p>' }];
    dataAccess.replaceInGlossaryDefinitions.mockResolvedValue({
      success: true,
      replacedOccurrenceCount: 1,
      entries,
    });

    expect(await replace()).toMatchObject({
      success: true,
      replacedOccurrenceCount: 1,
      entries,
    });
    expect(dataAccess.hasPermission).toHaveBeenCalledWith(
      expect.objectContaining({ permission: 'editor.edit' }),
    );
    expect(dataAccess.replaceInGlossaryDefinitions).toHaveBeenCalledWith({
      client: { marker: 'client' },
      workUuid: 'w-1',
      searchText: 'sage',
      replaceText: 'seer',
      occurrence: { entryUuid: 'e-1', start: 3, definition: '<p>A sage.</p>' },
    });
  });

  it('writes nothing for a user without editor.edit', async () => {
    dataAccess.hasPermission.mockResolvedValue(false);

    const result = await replace();

    expect(result).toMatchObject({ success: false, outcomeUnknown: false });
    expect(result.error).toBeTruthy();
    expect(dataAccess.replaceInGlossaryDefinitions).not.toHaveBeenCalled();
  });

  it('says when a definition changed since it was read', async () => {
    dataAccess.replaceInGlossaryDefinitions.mockResolvedValue({
      success: false,
      reason: 'stale',
      error: 'changed',
      outcomeUnknown: false,
    });

    expect(await replace()).toMatchObject({
      success: false,
      stale: true,
      error: 'changed',
      entries: [],
    });
  });
});
