import { loadFilesSync } from '@graphql-tools/load-files';
import { mergeTypeDefs } from '@graphql-tools/merge';
import { buildASTSchema, Kind, validate, type DocumentNode } from 'graphql';
import { join } from 'node:path';
import * as generated from './generated/graphql';

const schema = buildASTSchema(
  mergeTypeDefs(
    loadFilesSync(
      join(__dirname, '../../../../apps/api-graphql/src/graphql/schema'),
      {
        extensions: ['graphql'],
        recursive: true,
      },
    ),
  ),
);

const operations = Object.entries(generated).filter(
  (entry): entry is [string, DocumentNode] =>
    entry[0].endsWith('Document') &&
    (entry[1] as DocumentNode).definitions.some(
      (definition) => definition.kind === Kind.OPERATION_DEFINITION,
    ),
);

describe('generated documents', () => {
  it('include every operation', () => {
    expect(operations.length).toBeGreaterThan(50);
  });

  // The server runs every rule, an unused fragment included, and the read
  // functions answer a rejected document with an empty result.
  it.each(operations)('%s passes every validation rule', (_, document) => {
    expect(validate(schema, document).map((error) => error.message)).toEqual(
      [],
    );
  });
});
