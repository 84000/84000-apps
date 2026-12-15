import type { DataClient } from '../types';
import { readGlossaryInstanceInputs } from './glossary-instances';

const WORK = 'w0000000-0000-4000-8000-000000000000';
const MIND = 'a1000000-0000-4000-8000-000000000000';
const MIND_ALT = 'a1100000-0000-4000-8000-000000000000';
const MIND_BO = 'a1200000-0000-4000-8000-000000000000';
const DEATH = 'b2000000-0000-4000-8000-000000000000';

type Row = Record<string, unknown>;

/** A PostgREST stand-in: equality, `in`, `order` and `limit` over fixed rows. */
const fakeClient = (tables: Record<string, Row[]>, entries: Row[]) => {
  const from = (name: string) => {
    const rows = tables[name.replace(/^draft_|_draft$/, '')] ?? [];
    const filters: ((r: Row) => boolean)[] = [];
    let limit = Infinity;
    const where = (f: (r: Row) => boolean) => {
      filters.push(f);
      return b;
    };
    const b = {
      select: () => b,
      eq: (c: string, v: unknown) => where((r) => r[c] === v),
      in: (c: string, vs: unknown[]) => where((r) => vs.includes(r[c])),
      not: (c: string) => where((r) => r[c] !== null),
      is: (c: string) => where((r) => r[c] === null),
      order: () => b,
      limit: (n: number) => {
        limit = n;
        return b;
      },
      then: (resolve: (v: unknown) => void) =>
        resolve({
          data: rows.filter((r) => filters.every((f) => f(r))).slice(0, limit),
          error: null,
        }),
    };
    return b;
  };
  return {
    from,
    rpc: async () => ({ data: entries, error: null }),
  } as unknown as DataClient;
};

const glossary = (uuid: string, name: string, termType: string | null) => ({
  uuid,
  work_uuid: WORK,
  authority_uuid: `auth-${uuid.slice(0, 2)}`,
  name_uuid: name,
  definition: null,
  definition_rend: null,
  termType,
  attestation: null,
});

const passage = (
  uuid: string,
  sort: number,
  label: string | null,
  content: string,
) => ({
  uuid,
  work_uuid: WORK,
  content,
  label,
  sort,
  parent: null,
  type: 'translation',
  toh: null,
});

const annotation = (
  uuid: string,
  passage_uuid: string,
  type: string,
  start: number,
  end: number,
  content: unknown = [],
) => ({ uuid, passage_uuid, type, start, end, content, toh: null });

const tables = {
  passages: [
    passage('p1000000-0000-4000-8000-000000000000', 1, null, 'The Sūtra'),
    passage(
      'p2000000-0000-4000-8000-000000000000',
      2,
      '1.1',
      'Mind and death.',
    ),
  ],
  passage_annotations: [
    annotation('n1', 'p2000000-0000-4000-8000-000000000000', 'span', 9, 14, [
      { 'text-style': 'foreign' },
    ]),
    // Cites a child name: counts for its entry.
    annotation(
      'n2',
      'p2000000-0000-4000-8000-000000000000',
      'glossary-instance',
      0,
      4,
      [{ uuid: MIND_BO }],
    ),
    annotation(
      'n3',
      'p1000000-0000-4000-8000-000000000000',
      'inline-title',
      4,
      9,
    ),
    annotation('n4', 'p2000000-0000-4000-8000-000000000000', 'span', 0, 4, [
      { 'text-style': 'emphasis' },
    ]),
  ],
  glossaries: [
    glossary(MIND, 'nm', 'translationMain'),
    glossary(MIND_ALT, 'nm-alt', 'translationAlternative'),
    glossary(MIND_BO, 'nm-bo', null),
    glossary(DEATH, 'nd', 'translationMain'),
  ],
  glossary_edges: [
    { parent_uuid: MIND, child_uuid: MIND },
    { parent_uuid: MIND, child_uuid: MIND_ALT },
    { parent_uuid: MIND, child_uuid: MIND_BO },
    { parent_uuid: DEATH, child_uuid: DEATH },
  ],
  names: [
    { uuid: 'nm', content: 'mind', content_transformed: null, language: 'en' },
    {
      uuid: 'nm-alt',
      content: 'thought',
      content_transformed: null,
      language: 'en',
    },
    {
      uuid: 'nm-bo',
      content: 'sems',
      content_transformed: 'སེམས',
      language: 'Bo-Ltn',
    },
    { uuid: 'nd', content: 'death', content_transformed: null, language: 'en' },
  ],
  authorities: [
    {
      uuid: 'auth-a1',
      headword: 'citta',
      headword_language: 'Sa-Ltn',
      definition: null,
    },
    {
      uuid: 'auth-b2',
      headword: 'maraṇa',
      headword_language: 'Sa-Ltn',
      definition: null,
    },
  ],
};

const entry = (uuid: string, gloss_mode: string) => ({
  uuid,
  work_uuid: WORK,
  authority_uuid: `auth-${uuid.slice(0, 2)}`,
  definition: null,
  definition_rend: null,
  gloss_mode,
  names: [],
});

describe('readGlossaryInstanceInputs', () => {
  it('reads what the matcher takes, as a draft snapshot gives eft', async () => {
    const client = fakeClient(tables, [
      entry(DEATH, 'marked'),
      entry(MIND, 'match'),
    ]);
    expect(await readGlossaryInstanceInputs(client, WORK)).toEqual({
      terms: [
        {
          uuid: DEATH,
          anchor: 'g-b2000000',
          english: 'death',
          glossMode: 'marked',
        },
        {
          uuid: MIND,
          anchor: 'g-a1000000',
          english: 'mind',
          alternatives: 'thought',
          glossMode: 'match',
        },
      ],
      passages: [
        {
          uuid: 'p1000000-0000-4000-8000-000000000000',
          anchor: 'p-p1000000',
          label: '',
          type: 'translation',
          content: 'The Sūtra',
        },
        {
          uuid: 'p2000000-0000-4000-8000-000000000000',
          anchor: 'p-p2000000',
          label: '1.1',
          type: 'translation',
          content: 'Mind and death.',
        },
      ],
      annotations: [
        {
          passage: 'p2000000-0000-4000-8000-000000000000',
          type: 'glossary-instance',
          start: 0,
          end: 4,
          glossary: MIND,
        },
        {
          passage: 'p1000000-0000-4000-8000-000000000000',
          type: 'inline-title',
          start: 4,
          end: 9,
        },
        {
          passage: 'p2000000-0000-4000-8000-000000000000',
          type: 'span',
          start: 0,
          end: 4,
          content: [{ 'text-style': 'emphasis' }],
        },
        {
          passage: 'p2000000-0000-4000-8000-000000000000',
          type: 'span',
          start: 9,
          end: 14,
          content: [{ 'text-style': 'foreign' }],
        },
      ],
    });
  });

  it('returns null when an entry is missing from what was read', async () => {
    const client = fakeClient(tables, [entry(MIND, 'match')]);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await readGlossaryInstanceInputs(client, WORK)).toBeNull();
  });

  it('returns null when the entries cannot be read', async () => {
    const client = fakeClient(tables, []);
    (client as unknown as { rpc: unknown }).rpc = async () => ({
      data: null,
      error: { message: 'denied' },
    });
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await readGlossaryInstanceInputs(client, WORK)).toBeNull();
  });
});
