/**
 * Imports third-party dictionaries into the `lexicon` schema from the manifest
 * beside this file. See README.md for the steps.
 *
 *   npx tsx --tsconfig tsconfig.base.json apps/node-scripts/src/dictionaries/import.ts \
 *     <slug>... | --all [--dry-run] [--manifest <file>] [--files <dir>]
 */

import '../load-env';
import {
  buildRows,
  connect,
  loadDictionary,
  selectDictionaries,
  type DictionaryRows,
} from '@eightyfourthousand/lib-lexicon/ssr';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const USAGE =
  'usage: import.ts <slug>... | --all [--dry-run] [--manifest <file>] [--files <dir>]';

const required = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`set ${name}`);
  return value;
};

/** The message alone: a connection error can carry the URL and its password. */
const messageOf = (error: unknown): string => {
  if (error instanceof AggregateError) {
    return error.errors.map(messageOf).join('; ');
  }
  return error instanceof Error ? error.message : 'the import failed';
};

const printCounts = (slug: string, rows: DictionaryRows) => {
  const { entries, keys, equivalents, withoutEquivalents, damaged } = rows;
  console.log(`${slug}: ${entries.length} entries`);
  console.log(`${slug}: ${keys.length} lookup keys`);
  console.log(`${slug}: ${equivalents.length} equivalents`);
  console.log(`${slug}: ${withoutEquivalents} entries without equivalents`);
  if (damaged) {
    console.log(`${slug}: ${damaged} entries with damaged characters`);
  }
};

/** Says which dictionary a failure is about. */
const named = async <T>(slug: string, work: () => T | Promise<T>) => {
  try {
    return await work();
  } catch (error) {
    throw new Error(`${slug}: ${messageOf(error)}`);
  }
};

const run = async () => {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      all: { type: 'boolean', default: false },
      'dry-run': { type: 'boolean', default: false },
      manifest: {
        type: 'string',
        default: fileURLToPath(new URL('./manifest.json', import.meta.url)),
      },
      files: { type: 'string' },
    },
  });
  // Either names or --all, never both and never neither.
  if (values.all === positionals.length > 0) throw new Error(USAGE);

  const { selected, excluded } = selectDictionaries(
    JSON.parse(readFileSync(values.manifest, 'utf8')),
    values.all ? 'all' : positionals,
  );
  const filesDir = values.files ?? required('LEXICON_FILES_DIR');
  for (const slug of excluded) console.log(`${slug}: skipped, excluded`);

  if (values['dry-run']) {
    for (const dictionary of selected) {
      await named(dictionary.slug, () =>
        printCounts(dictionary.slug, buildRows(dictionary, filesDir)),
      );
      console.log(`${dictionary.slug}: dry run, nothing written`);
    }
    return;
  }

  const { sql, target } = connect(required('LEXICON_DATABASE_URL'));
  console.log(`database: ${target}`);
  try {
    for (const dictionary of selected) {
      const outcome = await named(dictionary.slug, () => {
        const rows = buildRows(dictionary, filesDir);
        printCounts(dictionary.slug, rows);
        return loadDictionary(sql, dictionary, rows);
      });
      console.log(`${dictionary.slug}: ${outcome}`);
    }
  } finally {
    await sql.end();
  }
};

run().catch((error: unknown) => {
  console.error(messageOf(error));
  process.exitCode = 1;
});
