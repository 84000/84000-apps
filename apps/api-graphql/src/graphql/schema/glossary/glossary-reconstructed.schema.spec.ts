import { loadFilesSync } from '@graphql-tools/load-files';
import { mergeTypeDefs } from '@graphql-tools/merge';
import { makeExecutableSchema } from '@graphql-tools/schema';
import { graphql } from 'graphql';
import { join } from 'node:path';

import type { GraphQLContext } from '../../context';
import { resolvers } from '../../resolvers';
import {
  searchWorkGlossaryTermsResolver,
  workGlossaryTermsResolver,
} from './glossary.resolver';

jest.mock('@eightyfourthousand/lib-editing', () => ({
  blockFromPassage: () => null,
}));
jest.mock('@eightyfourthousand/data-access', () => ({
  ...jest.requireActual('@eightyfourthousand/data-access'),
  getGlossaryInstance: jest.fn(),
  getWorkGlossaryTermsPage: jest.fn(),
  searchWorkGlossaryTerms: jest.fn(),
}));

const dataAccess = jest.requireMock('@eightyfourthousand/data-access') as {
  getGlossaryInstance: jest.Mock;
  getWorkGlossaryTermsPage: jest.Mock;
  searchWorkGlossaryTerms: jest.Mock;
};

const ctx = { supabase: {}, source: 'published' } as unknown as GraphQLContext;
const work = { uuid: 'work-1' } as Parameters<
  typeof workGlossaryTermsResolver
>[0];

describe('reconstructedSanskrit', () => {
  beforeEach(() => jest.clearAllMocks());

  it('is served beside an unchanged sanskrit name', async () => {
    dataAccess.getGlossaryInstance.mockResolvedValue({
      uuid: 'g-1',
      authority: 'a-1',
      termNumber: 1,
      names: { sanskrit: 'abala', reconstructedSanskrit: ['abala'] },
    });
    const schema = makeExecutableSchema({
      typeDefs: mergeTypeDefs(
        loadFilesSync(join(__dirname, '..'), {
          extensions: ['graphql'],
          recursive: true,
        }),
      ),
      resolvers,
    });

    const result = await graphql({
      schema,
      source: `{ glossaryInstance(uuid: "g-1") {
        names { sanskrit reconstructedSanskrit }
      } }`,
      contextValue: ctx,
    });

    expect(result.errors).toBeUndefined();
    expect(JSON.parse(JSON.stringify(result.data))).toEqual({
      glossaryInstance: {
        names: { sanskrit: 'abala', reconstructedSanskrit: ['abala'] },
      },
    });
    expect(dataAccess.getGlossaryInstance).toHaveBeenCalledWith(
      expect.objectContaining({ withReconstructed: true }),
    );
  });

  it('is asked for by the term page and the term search', async () => {
    await workGlossaryTermsResolver(work, {}, ctx);
    await searchWorkGlossaryTermsResolver(work, { query: 'a' }, ctx);

    expect(dataAccess.getWorkGlossaryTermsPage).toHaveBeenCalledWith(
      expect.objectContaining({ withReconstructed: true }),
    );
    expect(dataAccess.searchWorkGlossaryTerms).toHaveBeenCalledWith(
      expect.objectContaining({ withReconstructed: true }),
    );
  });
});
