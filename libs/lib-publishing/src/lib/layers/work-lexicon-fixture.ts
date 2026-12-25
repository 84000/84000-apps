import type { LexiconSource } from '@eightyfourthousand/lib-lexicon/ssr';
import type { FolioSideText } from './work-folios';
import type { WorkLexiconReader } from './work-lexicon';

export const WORK = '0a1fe543-a2e2-40ab-8579-94318a54b075';

export type FakeSource = Partial<LexiconSource> & {
  slug: string;
  headwords?: string[];
  definition?: string;
};

export const side = (uuid: string, content: string): FolioSideText => ({
  folio_uuid: uuid,
  volume_number: 87,
  folio_number: 181,
  side: uuid,
  content,
});

/**
 * A work's data and six dictionaries, two of them restricted. A test may change
 * it between requests, or during one.
 */
export const studio = () => ({
  tohs: ['toh502'],
  sides: [side('a', 'རྒྱལ་པོ། བླ་མ། སེམས་དཔའི་'), side('b', 'རྡོ་རྗེ།')],
  sharers: [] as [string, string][],
  names: [['བླ་མ', 'སློབ་དཔོན'], ['ནམ་མཁའ་ལྡིང']],
  sources: [
    {
      slug: 'negi',
      headwords: ['rgyal po', 'bla ma', "sems dpa'", 'slob dpon'],
      definition: 'the golden\n  parrot ’phrase’ "quoted" རྒྱལ་པོ་ rājā',
    },
    { slug: 'mvy', headwords: ['rgyal po'] },
    { slug: 'verbs', headwords: ['chos'] },
    { slug: 'apte', headwordLanguage: 'sa', headwords: ['rāja'] },
    { slug: 'secret', permission: 'editor.edit', headwords: ['rgyal po'] },
    { slug: 'inner', permission: 'editor.admin', headwords: ['rgyal po'] },
  ] as FakeSource[],
  /** Runs as the entries are read. */
  whileReading: () => undefined as void,
  reads: [] as string[],
});

/** What the layer reads, from `data` as it stands at each read. */
export const fakeLexiconReader = (
  data: ReturnType<typeof studio>,
): WorkLexiconReader => {
  const uuidOf = ({ slug, uuid }: FakeSource) => uuid ?? `${slug}-v1`;
  const find = (uuid: string) =>
    data.sources.find((source) => uuidOf(source) === uuid);
  return {
    resolveWork: async (_client, work) =>
      data.tohs.includes(work) || work === WORK
        ? { uuid: WORK, tohs: data.tohs, title: null, draftTouchedAt: null }
        : null,
    readSides: async (_client, _uuid, toh) => {
      data.reads.push('sides');
      return data.tohs.includes(toh) ? data.sides : [];
    },
    readSideTexts: async () => data.sides,
    readSharers: async (_client, uuids) =>
      data.sharers.filter(([uuid]) => uuids.includes(uuid)),
    readGlossaryNames: async () => data.names,
    readSources: async () => {
      data.reads.push('sources');
      return data.sources.map((source) => ({
        uuid: uuidOf(source),
        slug: source.slug,
        title: source.title ?? `The ${source.slug}`,
        citation: source.citation ?? null,
        licenseNote: source.licenseNote ?? `Terms of ${source.slug}.`,
        permission: source.permission ?? 'editor.read',
        headwordLanguage: source.headwordLanguage ?? 'bo',
      }));
    },
    readForms: async (_client, uuid) => {
      const source = find(uuid);
      data.reads.push(`forms ${source?.slug}`);
      return (source?.headwords ?? []).map((form, position) => ({
        form,
        position,
      }));
    },
    readEntries: async (_client, uuid, positions) => {
      const source = find(uuid);
      data.reads.push(`entries ${source?.slug}`);
      const entries = positions.map((position) => ({
        position,
        headword: (source?.headwords?.[position] ?? '').replace("'", '’'),
        definition: source?.definition ?? `from ${source?.slug}`,
        equivalents: [{ language: 'sa' as const, term: 'rājan' }],
      }));
      data.whileReading();
      return entries;
    },
  };
};
