import type {
  DataClient,
  GlossaryEntryDTO,
} from '@eightyfourthousand/data-access';
import { glossaryRecord, readGlossaryDetails } from './glossary-records';
import {
  assembleGlossaryTerms,
  type PublishedGlossaryTerm,
} from '@eightyfourthousand/data-access/read';

const WORK = '2cd55d9c-a17c-4d9f-9fce-e32e05b0192d';
const AUTHORITY = 'a0000000-0000-4000-8000-000000000001';

const term = (uuid: string): PublishedGlossaryTerm => ({
  glossary_uuid: uuid,
  authority_uuid: AUTHORITY,
  work_uuid: WORK,
  headword: 'samantabhadra',
  headword_language: 'Sa-Ltn',
  english: 'Samantabhadra',
  wylie: null,
  tibetan: null,
  sanskrit_plain: null,
  sanskrit_attested: null,
  chinese: null,
  pali: null,
  alternatives: 'All-Good',
  definition: '<p>Shown.</p>',
  english_sort: 'samantabhadra',
  headword_sort: 'samantabhadra',
  term_number: 1,
  search_text: null,
});

const dto = (uuid: string): GlossaryEntryDTO => ({
  uuid,
  work_uuid: WORK,
  authority_uuid: AUTHORITY,
  definition: '<p>Own.</p>',
  definition_rend: 'appendWithStandard',
  gloss_mode: 'match',
  names: [
    {
      glossary_uuid: uuid,
      name_uuid: 'n0000000-0000-4000-8000-000000000001',
      name_authority_uuid: AUTHORITY,
      language: 'en',
      content: 'Samantabhadra',
      content_transformed: null,
      term_type: 'translationMain',
      attestation: null,
    },
  ],
});

/** Answers `read_glossary_entries` for the uuids asked, leaving out `missing`. */
const fakeClient = ({
  missing = [] as string[],
  authorities = [] as Record<string, unknown>[],
} = {}) => {
  const rpcs: string[][] = [];
  const tables: string[] = [];
  const builder: Record<string, unknown> = {};
  for (const method of ['select', 'in', 'or', 'gt', 'order']) {
    builder[method] = () => builder;
  }
  builder['limit'] = async () => ({ data: authorities, error: null });
  const client = {
    rpc: async (_name: string, { p_uuids }: { p_uuids: string[] }) => {
      rpcs.push(p_uuids);
      return {
        data: p_uuids.filter((u) => !missing.includes(u)).map(dto),
        error: null,
      };
    },
    from: (table: string) => {
      tables.push(table);
      return builder;
    },
  } as unknown as DataClient;
  return { client, rpcs, tables };
};

const uuids = Array.from(
  { length: 1203 },
  (_, i) => `00000000-0000-4000-8000-${i.toString(16).padStart(12, '0')}`,
);

describe('readGlossaryDetails', () => {
  it('reads every draft entry in batches, reusing authorities already read', async () => {
    const { client, rpcs, tables } = fakeClient();
    const details = await readGlossaryDetails({
      client,
      workUuid: WORK,
      source: 'draft',
      terms: uuids.map(term),
      standardDefinitions: new Map([[AUTHORITY, '']]),
    });
    expect(rpcs.map((batch) => batch.length)).toEqual([500, 500, 203]);
    expect(details.entries?.size).toBe(uuids.length);
    expect(details.entries?.get(uuids[0])?.definitionRend).toBe(
      'appendWithStandard',
    );
    expect(tables).toEqual([]);
  });

  it('refuses a draft read that lost an entry midway', async () => {
    const { client } = fakeClient({ missing: [uuids[3]] });
    await expect(
      readGlossaryDetails({
        client,
        workUuid: WORK,
        source: 'draft',
        terms: uuids.slice(0, 5).map(term),
        standardDefinitions: new Map(),
      }),
    ).rejects.toThrow(/changed while they were read/);
  });

  it('reads no entries for a published version, and reads its authorities', async () => {
    const { client, rpcs, tables } = fakeClient({
      authorities: [{ uuid: AUTHORITY, definition: null }],
    });
    const details = await readGlossaryDetails({
      client,
      workUuid: WORK,
      source: 'published',
      terms: [term(uuids[0])],
    });
    expect(rpcs).toEqual([]);
    expect(tables).toEqual(['authorities']);
    expect(details).toEqual({
      entries: null,
      standardDefinitions: new Map([[AUTHORITY, '']]),
    });
  });
});

describe('glossaryRecord', () => {
  it('is the full entry plus reader-only fields', async () => {
    const { client } = fakeClient();
    const details = await readGlossaryDetails({
      client,
      workUuid: WORK,
      source: 'draft',
      terms: [term(uuids[0])],
      standardDefinitions: new Map([[AUTHORITY, '<p>Standard.</p>']]),
    });
    const record = glossaryRecord(term(uuids[0]), 'g-00000000', details);
    const {
      anchor,
      english,
      alternatives,
      authority,
      readerDefinition,
      ...entry
    } = record;
    expect(entry).toEqual(details.entries?.get(uuids[0]));
    expect({
      anchor,
      english,
      alternatives,
      authority,
      readerDefinition,
    }).toEqual({
      anchor: 'g-00000000',
      english: 'Samantabhadra',
      alternatives: 'All-Good',
      authority: {
        uuid: AUTHORITY,
        headword: 'samantabhadra',
        definition: '<p>Standard.</p>',
      },
      readerDefinition: '<p>Shown.</p>',
    });
  });

  it('keeps uuids and reader-only fields for a published term', () => {
    expect(
      glossaryRecord(term(uuids[0]), 'g-00000000', {
        entries: null,
        standardDefinitions: new Map(),
      }),
    ).toEqual({
      uuid: uuids[0],
      workUuid: WORK,
      authorityUuid: AUTHORITY,
      anchor: 'g-00000000',
      english: 'Samantabhadra',
      alternatives: 'All-Good',
      authority: { uuid: AUTHORITY, headword: 'samantabhadra', definition: '' },
      readerDefinition: '<p>Shown.</p>',
    });
  });

  it('shows an empty definition when overriding with a missing standard one', () => {
    const [assembled] = assembleGlossaryTerms({
      workUuid: WORK,
      glossaries: [
        {
          uuid: uuids[0],
          work_uuid: WORK,
          authority_uuid: AUTHORITY,
          name_uuid: 'n1',
          definition: '<p>Own.</p>',
          definition_rend: 'overrideWithStandard',
          termType: null,
          attestation: null,
        },
      ],
      edges: [{ parent_uuid: uuids[0], child_uuid: uuids[0] }],
      names: [
        { uuid: 'n1', content: 'x', content_transformed: null, language: 'en' },
      ],
      authorities: [
        {
          uuid: AUTHORITY,
          headword: 'x',
          headword_language: 'en',
          definition: null,
        },
      ],
    });
    const record = glossaryRecord(assembled, 'g-1', {
      entries: null,
      standardDefinitions: new Map([[AUTHORITY, '']]),
    });
    expect(record.readerDefinition).toBe('');
    expect(record.authority.definition).toBe('');
  });
});
