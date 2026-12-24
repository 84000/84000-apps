import { z } from 'zod';
import { EQUIVALENT_PATTERNS, TERM_SPELLINGS } from './equivalents';
import { HEADWORD_SPELLINGS, KEY_SPELLINGS } from './normalize';

const FORMATS = ['stardict'];
const LOADED = ['load', 'load-restricted'];

const dictionarySchema = z.strictObject({
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  title: z.string().min(1),
  citation: z.string().min(1).nullable(),
  /** What we know about the terms of use, and where that comes from. */
  license: z.string().min(1),
  decision: z.enum(['load', 'load-restricted', 'exclude']),
  permission: z.enum(['editor.read', 'editor.edit', 'editor.admin']),
  languages: z.strictObject({
    headword: z.enum(['bo', 'sa']),
    definition: z.array(z.enum(['bo', 'sa', 'en'])).min(1),
    headword_spelling: z.enum(HEADWORD_SPELLINGS),
    /** For the `.syn` keys. Null when the bundle has none. */
    key_spelling: z.enum(KEY_SPELLINGS).nullable(),
  }),
  /** Null when the definitions mark no equivalents. */
  equivalents: z
    .strictObject({
      pattern: z.enum(EQUIVALENT_PATTERNS),
      language: z.enum(['sa', 'en']),
      spelling: z.enum(TERM_SPELLINGS),
    })
    .nullable(),
  /** Whether the text may be sent to an outside service, and why. */
  external_processing: z.strictObject({
    allowed: z.boolean(),
    reason: z.string().min(1),
  }),
  /**
   * Set where headwords lost their last syllables to the start of the
   * definition. The import adds the full word as a lookup key.
   */
  recover_cut_headwords: z.boolean().optional(),
  machine_generated: z.boolean(),
  format: z.string(),
  /** The bundle's `.ifo`, relative to the dictionaries folder. */
  files: z.string().min(1),
});
export type Dictionary = z.infer<typeof dictionarySchema>;

const manifestSchema = z.object({
  dictionaries: z
    .array(
      z.looseObject({
        slug: z.string(),
        decision: z.string().optional(),
        format: z.string().optional(),
      }),
    )
    .refine(
      (entries) => new Set(entries.map((e) => e.slug)).size === entries.length,
      'two entries have the same slug',
    ),
});
type ManifestEntry = z.infer<typeof manifestSchema>['dictionaries'][number];

const check = (slug: string, entry?: ManifestEntry): Dictionary => {
  if (!entry) throw new Error(`no manifest entry for ${slug}`);
  if (!entry.decision || !LOADED.includes(entry.decision)) {
    throw new Error(`no license decision for ${slug}`);
  }
  if (!entry.format || !FORMATS.includes(entry.format)) {
    throw new Error(`unsupported format ${entry.format} for ${slug}`);
  }
  const parsed = dictionarySchema.safeParse(entry);
  if (!parsed.success) {
    throw new Error(`manifest entry ${slug}: ${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
};

/**
 * The dictionaries to import: the ones named, or with `'all'` every one that
 * isn't excluded. Any that may not or can't be loaded fails the whole
 * selection, so nothing is written on the way to finding out.
 */
export const selectDictionaries = (
  manifest: unknown,
  slugs: string[] | 'all',
): { selected: Dictionary[]; excluded: string[] } => {
  const parsed = manifestSchema.safeParse(manifest);
  if (!parsed.success) {
    throw new Error(`manifest: ${z.prettifyError(parsed.error)}`);
  }
  const entries = parsed.data.dictionaries;
  if (slugs === 'all') {
    const isExcluded = (e: ManifestEntry) => e.decision === 'exclude';
    return {
      selected: entries
        .filter((e) => !isExcluded(e))
        .map((e) => check(e.slug, e)),
      excluded: entries.filter(isExcluded).map((e) => e.slug),
    };
  }
  const bySlug = new Map(entries.map((e) => [e.slug, e]));
  return {
    selected: [...new Set(slugs)].map((slug) => check(slug, bySlug.get(slug))),
    excluded: [],
  };
};
