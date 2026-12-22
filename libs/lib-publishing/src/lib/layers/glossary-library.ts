/**
 * `glossary.library`: every live published glossary entry in the canon, with the
 * authorities they use, as TSV. Published only: a published version is immutable, so
 * the entries are read by version and checked against the live versions afterwards.
 */

import {
  parseTohList,
  stripDefinitionSources,
  type DataClient,
} from '@eightyfourthousand/data-access';
import { z } from 'zod';
import { sha256 } from '../serialize';
import { TIBETAN_FORMATS } from './format';
import type {
  LayerContext,
  LayerFiles,
  LayerResolution,
  SnapshotLayer,
} from './types';
import { readByIn, readKeyset } from '@eightyfourthousand/data-access/read';

/** A work with a live published version. */
export interface LibraryWork {
  uuid: string;
  versionUuid: string;
  /** Primary first. */
  tohs: string[];
}

/** One published glossary entry, as `published_glossaries` holds it. */
export interface LibraryEntryRow {
  glossary_uuid: string;
  authority_uuid: string;
  work_uuid: string;
  version_uuid: string;
  english: string | null;
  alternatives: string | null;
  wylie: string | null;
  sanskrit_attested: string | null;
  sanskrit_plain: string | null;
  chinese: string | null;
  pali: string | null;
  definition: string | null;
  term_number: number | null;
}

/** An authority, as `authorities` holds it. */
export interface LibraryAuthorityRow {
  uuid: string;
  headword: string | null;
  headword_language: string | null;
  definition: string | null;
}

/** Where the layer's rows come from; injectable for specs. */
export interface GlossaryLibrarySource {
  works(client: DataClient): Promise<LibraryWork[]>;
  entries(
    client: DataClient,
    versionUuids: readonly string[],
  ): Promise<LibraryEntryRow[]>;
  authorities(client: DataClient): Promise<LibraryAuthorityRow[]>;
}

const ENTRY_COLUMNS =
  'glossary_uuid, authority_uuid, work_uuid, version_uuid, english, alternatives, ' +
  'wylie, sanskrit_attested, sanskrit_plain, chinese, pali, definition, term_number';

/** Reads through the request's service_role client. */
export const databaseLibrarySource: GlossaryLibrarySource = {
  works: async (client) => {
    const rows = await readKeyset<{
      uuid: string;
      toh: string | null;
      published_version_uuid: string;
    }>({
      build: () =>
        client
          .from('works')
          .select('uuid, toh, published_version_uuid')
          .not('published_version_uuid', 'is', null),
      idColumn: 'uuid',
      what: 'published works',
    });
    return rows.map((w) => ({
      uuid: w.uuid,
      versionUuid: w.published_version_uuid,
      tohs: parseTohList(w.toh),
    }));
  },
  entries: (client, versionUuids) =>
    readByIn<LibraryEntryRow & Record<string, unknown>>({
      client,
      table: 'published_glossaries',
      columns: ENTRY_COLUMNS,
      column: 'version_uuid',
      values: versionUuids,
      sortColumn: 'version_uuid',
      idColumn: 'glossary_uuid',
      what: 'published glossary library',
    }),
  authorities: (client) =>
    readKeyset<LibraryAuthorityRow & Record<string, unknown>>({
      build: () =>
        client
          .from('authorities')
          .select('uuid, headword, headword_language, definition'),
      idColumn: 'uuid',
      what: 'published glossary authorities',
    }),
};

/** Under `dir`. */
export const LIBRARY_PATHS = {
  entries: 'entries.tsv',
  authorities: 'authorities.tsv',
} as const;

const LIBRARY_DIR = 'glossary-library';

/** Bumped when the files change shape. */
const LIBRARY_FORMAT_VERSION = 1;

/** A typical compressed download, for the bundle cap. */
const ESTIMATED_BYTES = 10 * 1024 * 1024;

const DAY_MS = 24 * 60 * 60 * 1000;

const ENTRY_HEADER = [
  'uuid',
  'authority',
  'work',
  'toh',
  'english',
  'alternatives',
  'wylie',
  'sanskrit',
  'chinese',
  'pali',
  'definition',
];

const AUTHORITY_HEADER = [
  'uuid',
  'headword',
  'headword_language',
  'definition',
];

/** A cell exactly as stored: backslash, tab, newline and return escaped. Pure. */
export const libraryCell = (value: string | null | undefined): string =>
  (value ?? '').replace(
    /[\\\t\n\r]/g,
    (c) => ({ '\\': '\\\\', '\t': '\\t', '\n': '\\n', '\r': '\\r' })[c] ?? c,
  );

const row = (cells: (string | null | undefined)[]): string =>
  cells.map(libraryCell).join('\t');

const lines = (header: string[], rows: string[]): string =>
  [header.join('\t'), ...rows].join('\n') + '\n';

const collator = new Intl.Collator('en', { numeric: true });

/** The layer's files: entries by Toh and term number, authorities by uuid. Pure. */
export const renderGlossaryLibrary = ({
  works,
  entries,
  authorities,
}: {
  works: readonly LibraryWork[];
  entries: readonly LibraryEntryRow[];
  authorities: readonly LibraryAuthorityRow[];
}): LayerFiles => {
  const workByUuid = new Map(works.map((w) => [w.uuid, w]));
  const primary = (uuid: string) => workByUuid.get(uuid)?.tohs[0] ?? '\uffff';
  const sorted = [...entries].sort(
    (a, b) =>
      collator.compare(primary(a.work_uuid), primary(b.work_uuid)) ||
      a.work_uuid.localeCompare(b.work_uuid) ||
      (a.term_number ?? Infinity) - (b.term_number ?? Infinity) ||
      a.glossary_uuid.localeCompare(b.glossary_uuid),
  );
  const used = new Set(entries.map((e) => e.authority_uuid));
  return new Map([
    [
      LIBRARY_PATHS.entries,
      lines(
        ENTRY_HEADER,
        sorted.map((e) =>
          row([
            e.glossary_uuid,
            e.authority_uuid,
            e.work_uuid,
            (workByUuid.get(e.work_uuid)?.tohs ?? []).join(','),
            e.english,
            e.alternatives,
            e.wylie,
            e.sanskrit_attested || e.sanskrit_plain,
            e.chinese,
            e.pali,
            e.definition && stripDefinitionSources(e.definition),
          ]),
        ),
      ),
    ],
    [
      LIBRARY_PATHS.authorities,
      lines(
        AUTHORITY_HEADER,
        authorities
          .filter((a) => used.has(a.uuid))
          .sort((a, b) => a.uuid.localeCompare(b.uuid))
          .map((a) =>
            row([a.uuid, a.headword, a.headword_language, a.definition]),
          ),
      ),
    ],
  ]);
};

const versionKey = (works: readonly LibraryWork[]): string =>
  works
    .map((w) => `${w.uuid}:${w.versionUuid}`)
    .sort()
    .join('\n');

const options = z.strictObject({});

/** The layer, reading through `data`. */
export const createGlossaryLibraryLayer = (
  data: GlossaryLibrarySource = databaseLibrarySource,
): SnapshotLayer<typeof options> => ({
  name: 'glossary.library',
  description:
    'Every live published glossary entry in the canon, one per line (`entries.tsv`: entry, authority and work uuids, Toh numbers, English, alternatives, Wylie, Sanskrit, Chinese, Pali, and the definition the reader shows), and each authority those entries use with its headword and standard definition (`authorities.tsv`). Tibetan is in Wylie only. For finding how other works gloss a term.',
  permission: 'editor.read',
  scope: 'canon',
  options,
  sources: ['published'],
  typicalSize: 'about 31 MB uncompressed, 9 MB compressed',
  prebuilt: false,
  // No Tibetan script, so any bundle format.
  tibetanFormats: TIBETAN_FORMATS,
  resolve: async (ctx: LayerContext): Promise<LayerResolution> => {
    let works: LibraryWork[];
    try {
      works = await ctx.memo('glossary-library:works', () =>
        data.works(ctx.client),
      );
    } catch (error) {
      console.error('Reading published works failed:', error);
      return {
        status: 'error',
        error: 'The published works could not be read. Try again shortly.',
      };
    }
    // Authorities are not versioned, so the output also turns over daily.
    const day = Math.floor(ctx.now() / DAY_MS);
    const versions = sha256(versionKey(works)).slice(0, 16);
    return {
      status: 'ready',
      kind: 'generated',
      dir: LIBRARY_DIR,
      dataVersion: `v${LIBRARY_FORMAT_VERSION}:published:${versions}:day:${day}`,
      estimatedBytes: ESTIMATED_BYTES,
      generate: async () => {
        const [entries, authorities] = await Promise.all([
          data.entries(
            ctx.client,
            works.map((w) => w.versionUuid),
          ),
          data.authorities(ctx.client),
        ]);
        const now = await data.works(ctx.client);
        if (versionKey(now) !== versionKey(works)) {
          throw new Error(
            'A work was published while glossary.library was read; request it again.',
          );
        }
        return renderGlossaryLibrary({ works, entries, authorities });
      },
    };
  },
  readme: (_options, { dir }) =>
    [
      'From the live PUBLISHED version of every work. Entries only in a draft are not here.',
      '',
      `- \`${dir}/${LIBRARY_PATHS.entries}\`: one published glossary entry per line, by Toh then term number, with a header row: ${ENTRY_HEADER.map((h) => `\`${h}\``).join(', ')}. \`uuid\` is the entry, \`authority\` its authority, \`work\` its work; \`toh\` lists the work's Toh numbers, primary first, comma-separated. \`wylie\` holds the Tibetan names in Wylie only; convert them with the CLI's conversion tools. \`sanskrit\` carries attestations as \`glossary.md\` does. \`definition\` is the definition the reader shows, as stored (HTML).`,
      `- \`${dir}/${LIBRARY_PATHS.authorities}\`: one authority per line that those entries use, by uuid, with a header row: ${AUTHORITY_HEADER.map((h) => `\`${h}\``).join(', ')}. \`definition\` is the current standard definition, empty when it has none; authorities are not versioned, so this file can lag an edit by up to a day.`,
      '- Cells are exactly as stored, with `\\` written `\\\\`, and a tab, newline or carriage return written `\\t`, `\\n` or `\\r`. An empty cell is an empty value.',
    ].join('\n'),
});
