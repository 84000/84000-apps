import { loadFilesSync } from '@graphql-tools/load-files';
import { mergeTypeDefs } from '@graphql-tools/merge';
import {
  buildASTSchema,
  Kind,
  parse,
  validate,
  visit,
  type DocumentNode,
} from 'graphql';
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

/** The string literals in a document, block strings included. */
const stringLiterals = (document: DocumentNode) => {
  const found: string[] = [];
  visit(document, {
    StringValue: (node) => {
      found.push(node.value);
    },
  });
  return found;
};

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

  // urql's printer adds a newline before a string literal, which changes the
  // value of a block string. Until the client prints some other way, no
  // operation may carry one.
  it('finds a string literal where there is one', () => {
    expect(
      stringLiterals(parse('query Q { a(b: "x", c: """  y""") }')),
    ).toEqual(['x', '  y']);
  });

  it.each(operations)('%s holds no string literal', (_, document) => {
    expect(stringLiterals(document)).toEqual([]);
  });
});
