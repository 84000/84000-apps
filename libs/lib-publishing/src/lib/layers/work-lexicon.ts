/**
 * `work.lexicon`: the entries that third-party dictionaries have for the compounds of
 * a work's Degé text and for the names in its draft glossary, to search on disk.
 *
 * Bundles are stored and shared between callers. So a dictionary's permission decides
 * two things here, both from one read of the dictionary list: what the request needs
 * (`accessFor`), and the data version the stored bundle is found under.
 */

import { createHash } from 'node:crypto';
import type { DataClient } from '@eightyfourthousand/data-access';
import {
  matchName,
  matchText,
  readDictionaryForms,
  readLexiconSources,
  readWholeEntries,
  TermIndex,
  type DictionaryForm,
  type LexiconSource,
  type TermMatch,
  type WholeEntry,
} from '@eightyfourthousand/lib-lexicon/ssr';
import { z } from 'zod';
import type { DraftWork } from '../snapshot/read-draft';
import { TIBETAN_FORMATS } from './format';
import { workOption } from './registry';
import type {
  LayerContext,
  LayerFiles,
  LayerPermission,
  LayerResolution,
  ResolvedGenerated,
  SnapshotLayer,
} from './types';
import {
  placementOf,
  placementOption,
  readTextsOf,
  studioFoliosReader,
  type WorkFoliosReader,
} from './work-folios';
import { readDraftGlossaryEntries } from './work-layers';
import {
  ENTRIES_FILE,
  mergeMatches,
  renderEntries,
  renderLexiconReadme,
  type DictionaryLimit,
  type LexiconSummary,
} from './work-lexicon-files';

/** Bump when the files change, matching rules included, so cached bundles are rebuilt. */
const GENERATOR_VERSION = 1;

/** The dictionaries every request takes unless it names others. */
const DEFAULT_PERMISSION = 'editor.read' satisfies LayerPermission;

/**
 * Compressed sizes, for the estimate. Terms repeat, so a long text levels off: about
 * 40 KB on the 2 sides of Toh 251, 2 MB on the 97 of Toh 145, 4 MB on the 9,431 of
 * Toh 8.
 */
const BYTES_PER_SIDE = 25_000;
const MAX_TEXT_BYTES = 5 * 1024 * 1024;
const BYTES_PER_GLOSSARY_TERM = 500;

/** The reads the layer makes; replaced in tests. */
export interface WorkLexiconReader extends Pick<
  WorkFoliosReader,
  'resolveWork' | 'readSides' | 'readSideTexts' | 'readSharers'
> {
  readSources(client: DataClient): Promise<LexiconSource[]>;
  readForms(client: DataClient, sourceUuid: string): Promise<DictionaryForm[]>;
  readEntries(
    client: DataClient,
    sourceUuid: string,
    positions: number[],
  ): Promise<WholeEntry[]>;
  /** The Tibetan names of each draft glossary term that has any. */
  readGlossaryNames(
    context: LayerContext,
    work: DraftWork,
  ): Promise<string[][]>;
}

const databaseReader: WorkLexiconReader = {
  ...studioFoliosReader,
  readSources: readLexiconSources,
  readForms: readDictionaryForms,
  readEntries: readWholeEntries,
  readGlossaryNames: async (context, work) =>
    (await readDraftGlossaryEntries(context, work))
      .map(({ names }) =>
        names
          .filter(({ language }) => language === 'Bo-Ltn')
          .map((name) => name.contentTransformed?.trim() || name.content.trim())
          .filter(Boolean),
      )
      .filter((names) => names.length > 0),
};

const options = z.strictObject({
  work: workOption(),
  toh: placementOption(),
  dictionaries: z
    .array(z.string().trim().min(1))
    .min(1)
    .transform((slugs) => [...new Set(slugs)].sort())
    .optional()
    .describe(
      'Slugs of the dictionaries to match, as `list-dictionaries` gives them. Defaults to every dictionary open to editor.read. Each one named needs its own permission.',
    ),
  fromText: z
    .boolean()
    .default(true)
    .describe(
      "Match the compounds of the work's Degé text. When false, only its glossary terms are matched.",
    ),
});

type Options = z.output<typeof options>;

/** The dictionaries a request takes, and what a default request leaves out. */
const chooseSources = (
  sources: readonly LexiconSource[],
  dictionaries: Options['dictionaries'],
) => {
  if (dictionaries) {
    return {
      included: sources.filter(({ slug }) => dictionaries.includes(slug)),
      leftOut: [],
      unknown: dictionaries.filter(
        (slug) => !sources.some((source) => source.slug === slug),
      ),
    };
  }
  const isDefault = ({ permission }: LexiconSource) =>
    permission === DEFAULT_PERMISSION;
  return {
    included: sources.filter(isDefault),
    leftOut: sources.filter((source) => !isDefault(source)),
    unknown: [],
  };
};

/** Everything about the dictionaries that the files or the access depend on. */
const versionOf = ({
  included,
  leftOut,
}: Pick<ReturnType<typeof chooseSources>, 'included' | 'leftOut'>) =>
  JSON.stringify([
    included,
    leftOut.map(({ slug, title, permission }) => [slug, title, permission]),
  ]);

const limitOf = (
  source: LexiconSource,
  forms: readonly DictionaryForm[],
): DictionaryLimit | undefined => {
  if (source.headwordLanguage !== 'bo') return 'no-tibetan-headwords';
  return forms.some(({ form }) => form.includes(' '))
    ? undefined
    : 'single-syllables';
};

/** What the glossary's names find by slug, and how many terms find nothing. */
const matchGlossary = (index: TermIndex, terms: readonly string[][]) => {
  const matches = new Map<string, TermMatch[]>();
  let notFound = 0;
  for (const names of terms) {
    const found = names.map((name) => matchName(index, name));
    if (found.every(({ size }) => size === 0)) notFound += 1;
    for (const [slug, some] of found.flatMap((each) => [...each])) {
      matches.set(slug, [...(matches.get(slug) ?? []), ...some]);
    }
  }
  return { matches, notFound };
};

const CHANGED =
  'A dictionary was being replaced or changed while work.lexicon was read. Nothing was built. Try again shortly.';

export const createWorkLexiconLayer = (
  reader: WorkLexiconReader = databaseReader,
): SnapshotLayer<typeof options> => {
  /** One read for what a request needs, what it holds and its data version. */
  const readSources = (context: LayerContext) =>
    context.memo('lexicon-sources', () => reader.readSources(context.client));

  /** Shared by the works of a bundle. The rows under a source's uuid never change. */
  const readForms = (context: LayerContext, { uuid }: LexiconSource) =>
    context.memo(`lexicon-forms:${uuid}`, () =>
      reader.readForms(context.client, uuid),
    );

  return {
    name: 'work.lexicon',
    description:
      "The entries that third-party dictionaries have for a work's terms, to search on disk without a tool call per term: one JSON line per term and entry (`entries.jsonl`: the term in Wylie and Tibetan script, where it came from, the headword, how it matched, the equivalents and the whole definition). The terms are the compounds of two or more syllables in the Degé text, the longest each dictionary has, and the Tibetan names in the draft glossary. The entries are not 84000 content: the work's own glossary comes first. Any catalogued work, with or without a draft or a glossary. By default it takes every dictionary open to editor.read; naming a restricted dictionary in `dictionaries` needs that dictionary's permission too. Can't share a bundle with `work.draft`.",
    permission: 'editor.read',
    accessFor: async ({ dictionaries }, context) => {
      const sources = await readSources(context);
      const { included, unknown } = chooseSources(sources, dictionaries);
      const needs: LayerPermission[] = [
        DEFAULT_PERMISSION,
        // The database's own names for them, checked there as they are.
        ...included.map(({ permission }) => permission as LayerPermission),
      ];
      return {
        needs: [...new Set(needs)],
        ...(unknown.length > 0
          ? {
              invalid: async (isGranted) => {
                const open: string[] = [];
                for (const { slug, permission } of sources) {
                  if (await isGranted(permission as LayerPermission)) {
                    open.push(slug);
                  }
                }
                return `No such dictionary: ${unknown.join(', ')}. The dictionaries you can name: ${open.join(', ') || 'none'}.`;
              },
            }
          : {}),
      };
    },
    scope: 'work',
    options,
    sources: ['draft'],
    typicalSize: '50 KB to 5 MB',
    prebuilt: false,
    // Both scripts are always written, so any bundle format.
    tibetanFormats: TIBETAN_FORMATS,
    resolve: async (
      context,
      { work, toh: requested, dictionaries, fromText },
    ): Promise<LayerResolution> => {
      const { client } = context;
      try {
        const chosen = chooseSources(await readSources(context), dictionaries);
        const { included, leftOut } = chosen;
        const found = await context.memo(`resolveDraftWork:${work}`, () =>
          reader.resolveWork(client, work),
        );
        if (!found) {
          return {
            status: 'not-found',
            error: `No work matches "${work}". Pass a Toh key such as "toh502" or a work uuid.`,
          };
        }
        const toh = placementOf(work, requested, found);
        // The view is keyed by the work and Toh, so a Toh of another work reads nothing.
        const sides =
          fromText && toh
            ? await reader.readSides(client, found.uuid, toh)
            : [];
        const sharers =
          toh && sides.length === 1
            ? await reader.readSharers(client, [sides[0].folio_uuid], toh)
            : [];
        // Read here and not in `generate`: renaming a term leaves no other trace, not
        // even on the draft's own timestamp.
        const terms = await reader.readGlossaryNames(context, found);
        const version = versionOf(chosen);
        const resolved: ResolvedGenerated = {
          kind: 'generated',
          dir: `${found.tohs[0] ?? found.uuid}/lexicon`,
          // Side text is not hashed, as in `work.folios`.
          dataVersion: `lexicon-v${GENERATOR_VERSION}-${createHash('sha256')
            .update(
              JSON.stringify([
                version,
                toh,
                sides.map((s) => [
                  s.folio_uuid,
                  s.volume_number,
                  s.folio_number,
                  s.side,
                ]),
                sharers,
                terms,
              ]),
            )
            .digest('hex')
            .slice(0, 32)}`,
          estimatedBytes:
            Math.min(sides.length * BYTES_PER_SIDE, MAX_TEXT_BYTES) +
            terms.length * BYTES_PER_GLOSSARY_TERM,
          generate: async (): Promise<LayerFiles> => {
            const forms = new Map<string, DictionaryForm[]>();
            const limits = new Map<string, DictionaryLimit>();
            for (const source of included) {
              const own =
                source.headwordLanguage === 'bo'
                  ? await readForms(context, source)
                  : [];
              if (own.length > 0) forms.set(source.slug, own);
              const limit = limitOf(source, own);
              if (limit) limits.set(source.slug, limit);
            }
            const index = new TermIndex(forms);
            const texts =
              toh && sides.length > 0
                ? await readTextsOf(sides, () =>
                    reader.readSideTexts(client, found.uuid, toh),
                  )
                : [];
            const glossary = matchGlossary(index, terms);
            const matches = mergeMatches(
              matchText(
                index,
                [...forms.keys()],
                texts.map(({ content }) => content),
              ),
              glossary.matches,
            );
            const entries = new Map<string, Map<number, WholeEntry>>();
            for (const { slug, uuid } of included) {
              const positions = matches
                .filter(({ source }) => source === slug)
                .map(({ position }) => position);
              const own = await reader.readEntries(client, uuid, [
                ...new Set(positions),
              ]);
              entries.set(slug, new Map(own.map((e) => [e.position, e])));
            }
            // After the last read: an import deletes the rows it replaces, and a
            // permission can be raised in place.
            const now = chooseSources(
              await reader.readSources(client),
              dictionaries,
            );
            if (versionOf(now) !== version) throw new Error(CHANGED);

            const summary: LexiconSummary = {
              included,
              leftOut,
              limits,
              text: !fromText
                ? { status: 'not-asked' }
                : toh && sides.length > 0
                  ? { status: 'read', toh, sides: sides.length }
                  : { status: 'no-folios', toh },
              sharedSide: [...new Set(sharers.map(([, other]) => other))],
              glossaryTerms: terms.length,
              glossaryTermsNotFound: glossary.notFound,
            };
            return new Map([
              [ENTRIES_FILE, renderEntries(matches, entries)],
              ['README.md', renderLexiconReadme(summary, matches)],
            ]);
          },
        };
        return { status: 'ready', ...resolved };
      } catch (error) {
        console.error(`Resolving the lexicon of ${work} failed:`, error);
        return {
          status: 'error',
          error: `The dictionary entries for ${work} could not be read. Try again shortly.`,
        };
      }
    },
    readme: (_options, { dir }) =>
      [
        "Entries of third-party dictionaries for the work's terms. They are not 84000 content, and the work's own glossary comes first.",
        '',
        `- \`${dir}/README.md\`: start here. The dictionaries included and left out, their licenses, the counts, and how to search.`,
        `- \`${dir}/${ENTRIES_FILE}\`: one JSON object per line, one line for each term and entry.`,
      ].join('\n'),
  };
};

export const workLexiconLayer = createWorkLexiconLayer();
