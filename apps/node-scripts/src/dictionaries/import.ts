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
  loadDictionary,
  projectHost,
  selectDictionaries,
  type DictionaryRows,
} from '@eightyfourthousand/lib-lexicon/ssr';
import { createServiceRoleClient } from '@eightyfourthousand/lib-publishing/ssr';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const USAGE =
  'usage: import.ts <slug>... | --all [--dry-run] [--manifest <file>] [--files <dir>]';

/** The error's message, without the key: a malformed one is quoted in it. */
const messageOf = (error: unknown): string => {
  const message = error instanceof Error ? error.message : 'the import failed';
  return ['SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SERVICE_KEY'].reduce(
    (text, name) => {
      const key = process.env[name]?.trim();
      return key ? text.replaceAll(key, `<${name}>`) : text;
    },
    message,
  );
};

const printCounts = (slug: string, rows: DictionaryRows) => {
  const { entries, keys, equivalents, withoutEquivalents, damaged } = rows;
  console.log(`${slug}: ${entries.length} entries`);
  console.log(`${slug}: ${keys.length} lookup keys`);
  if (rows.cutHeadwordKeys !== undefined) {
    console.log(
      `${slug}: ${rows.cutHeadwordKeys} lookup keys from cut headwords`,
    );
  }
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

  const manifest: unknown = JSON.parse(readFileSync(values.manifest, 'utf8'));
  const { selected, excluded } = selectDictionaries(
    manifest,
    values.all ? 'all' : positionals,
  );
  // Cut headwords are confirmed by other dictionaries, named here or not.
  const loaded = selected.some((d) => d.recover_cut_headwords)
    ? selectDictionaries(manifest, 'all').selected
    : [];
  const filesDir = values.files ?? process.env['LEXICON_FILES_DIR'];
  if (!filesDir) throw new Error('set LEXICON_FILES_DIR or pass --files');
  for (const slug of excluded) console.log(`${slug}: skipped, excluded`);

  if (values['dry-run']) {
    for (const dictionary of selected) {
      await named(dictionary.slug, () =>
        printCounts(dictionary.slug, buildRows(dictionary, filesDir, loaded)),
      );
      console.log(`${dictionary.slug}: dry run, nothing written`);
    }
    return;
  }

  const client = createServiceRoleClient();
  console.log(`project: ${projectHost(client)}`);
  for (const dictionary of selected) {
    const outcome = await named(dictionary.slug, () => {
      const rows = buildRows(dictionary, filesDir, loaded);
      printCounts(dictionary.slug, rows);
      return loadDictionary(client, dictionary, rows);
    });
    console.log(`${dictionary.slug}: ${outcome}`);
  }
};

run().catch((error: unknown) => {
  console.error(messageOf(error));
  process.exitCode = 1;
});
