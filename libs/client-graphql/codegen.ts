import type { CodegenConfig } from '@graphql-codegen/cli';
import { join } from 'path';

// Resolve paths from repo root
const repoRoot = join(__dirname, '../..');
const schemaPath = join(
  repoRoot,
  'apps/api-graphql/src/graphql/schema/**/*.graphql',
);
// Every operation and fragment is written with `graphql()` in a function file.
const documentsPath = [
  join(__dirname, 'src/lib/functions/**/*.ts'),
  '!' + join(__dirname, 'src/lib/functions/**/*.spec.ts'),
];
const outputDir = join(__dirname, 'src/lib/generated/');

const config: CodegenConfig = {
  schema: schemaPath,
  documents: documentsPath,
  generates: {
    [outputDir]: {
      preset: 'client',
      presetConfig: {
        // Result types are plain objects with every selected field, as the
        // functions and mappers read them; no fragment masking.
        fragmentMasking: false,
      },
      config: {
        // Documents are `TypedDocumentNode`s, which graphql-request and
        // @urql/core both accept and infer result and variable types from.
        documentMode: 'documentNode',
        enumsAsTypes: true,
        useTypeImports: true,
        scalars: { JSON: 'any' },
      },
    },
    // The schema's own object types, for the few the library exports by name.
    [join(outputDir, 'schema.ts')]: {
      plugins: ['typescript'],
      config: {
        enumsAsTypes: true,
        useTypeImports: true,
        scalars: { JSON: 'any' },
      },
    },
  },
  ignoreNoDocuments: false,
};

export default config;
