import type { DataClient } from '../types';
import { folioAnnotationBlock } from './save/deletion';
import { hasNoPassageReferences, readPassageReferences } from './references';

type Row = Record<string, unknown>;

/**
 * A client over in-memory tables, enough for the reads `readPassageReferences`
 * makes: `in`, `eq` and a `cs` filter on a jsonb array column.
 */
const fakeClient = (
  tables: Record<string, Row[]>,
  failing?: string,
): DataClient => {
  const query = (table: string) => {
    const tests: ((row: Row) => boolean)[] = [];
    const builder = {
      select: () => builder,
      order: () => builder,
      range: () => builder,
      in: (column: string, values: unknown[]) => {
        tests.push((row) => values.includes(row[column]));
        return builder;
      },
      eq: (column: string, value: unknown) => {
        tests.push((row) => row[column] === value);
        return builder;
      },
      filter: (column: string, _op: string, value: string) => {
        const [wanted] = JSON.parse(value) as Row[];
        tests.push((row) =>
          ((row[column] as Row[]) ?? []).some((item) =>
            Object.entries(wanted).every(([key, v]) => item[key] === v),
          ),
        );
        return builder;
      },
      then: (resolve: (value: unknown) => unknown) =>
        Promise.resolve(
          table === failing
            ? { data: null, error: { message: `${table} is down` } }
            : {
                data: (tables[table] ?? []).filter((row) =>
                  tests.every((test) => test(row)),
                ),
                error: null,
              },
        ).then(resolve),
    };
    return builder;
  };
  return { from: query } as unknown as DataClient;
};

const passages = [
  { uuid: 'note', label: 'n.1', work_uuid: 'work-a', works: { toh: 'toh44' } },
  { uuid: 'body', label: '1.1', work_uuid: 'work-a', works: { toh: 'toh44' } },
  { uuid: 'body-2', label: '1.2', work_uuid: 'work-a' },
  { uuid: 'elsewhere', label: '2.4', work_uuid: 'work-b' },
];

const tables = (): Record<string, Row[]> => ({
  passages,
  passage_annotations: [
    {
      uuid: 'endnote-link',
      type: 'end-note-link',
      passage_uuid: 'body',
      content: [{ uuid: 'note' }],
    },
    {
      uuid: 'mention',
      type: 'mention',
      passage_uuid: 'elsewhere',
      content: [{ uuid: 'note' }, { type: 'passage' }],
    },
    {
      uuid: 'link-inside',
      type: 'internal-link',
      passage_uuid: 'body-2',
      content: [{ uuid: 'body' }],
    },
    {
      uuid: 'glossary',
      type: 'glossary-instance',
      passage_uuid: 'body',
      content: [{ uuid: 'note' }],
    },
    {
      uuid: 'mark',
      type: 'comment',
      passage_uuid: 'note',
      content: [{ uuid: 'reply' }],
    },
  ],
  comments: [
    {
      uuid: 'root',
      parent_uuid: null,
      entity_uuid: 'note',
      mentions: [],
    },
    {
      uuid: 'reply',
      parent_uuid: 'root',
      entity_uuid: 'note',
      mentions: [],
    },
    {
      uuid: 'mentioning',
      parent_uuid: null,
      entity_uuid: 'body',
      mentions: [{ entity: 'note', linkType: 'passage' }],
    },
  ],
  folio_annotations_passage_alignments: [
    {
      uuid: 'aligned',
      passage_uuid: 'note',
      toh: '44',
      start_folio: '3a',
      end_folio: '3b',
    },
  ],
  folio_annotations: [{ uuid: 'folio', passage_uuid: 'note' }],
});

describe('readPassageReferences', () => {
  it('reads every kind of reference, with where a link lives', async () => {
    const result = await readPassageReferences({
      client: fakeClient(tables()),
      passageUuids: ['note'],
    });
    if ('error' in result) throw new Error(result.error);

    expect(
      [...result.data.links].sort((a, b) =>
        a.annotationUuid.localeCompare(b.annotationUuid),
      ),
    ).toEqual([
      {
        kind: 'end-note-link',
        annotationUuid: 'endnote-link',
        target: 'note',
        passageUuid: 'body',
        passageLabel: '1.1',
        workUuid: 'work-a',
        workToh: 'toh44',
        otherWork: false,
      },
      {
        kind: 'mention',
        annotationUuid: 'mention',
        target: 'note',
        passageUuid: 'elsewhere',
        passageLabel: '2.4',
        workUuid: 'work-b',
        workToh: null,
        otherWork: true,
      },
    ]);
    expect(result.data.commentMentions).toEqual([
      { commentUuid: 'mentioning', target: 'note' },
    ]);
    expect(result.data.alignments).toEqual([
      {
        uuid: 'aligned',
        target: 'note',
        toh: '44',
        startFolio: '3a',
        endFolio: '3b',
      },
    ]);
    expect(result.data.folioAnnotations).toEqual([
      { uuid: 'folio', target: 'note' },
    ]);
    // The mark names a reply; the thread is its root.
    expect(result.data.comments).toEqual([
      { threadUuid: 'root', target: 'note' },
    ]);
  });

  it('leaves out links held inside the set', async () => {
    const result = await readPassageReferences({
      client: fakeClient(tables()),
      passageUuids: ['body', 'body-2'],
    });
    if ('error' in result) throw new Error(result.error);

    expect(result.data.links).toEqual([]);
    expect(result.data.alignments).toEqual([]);
  });

  it('counts a thread written on a passage, marked or not', async () => {
    const result = await readPassageReferences({
      client: fakeClient(tables()),
      passageUuids: ['body'],
    });
    if ('error' in result) throw new Error(result.error);

    // No mark places it: the passage is all it has.
    expect(result.data.comments).toEqual([
      { threadUuid: 'mentioning', target: 'body' },
    ]);
  });

  it('reads nothing for a passage nothing points at', async () => {
    const result = await readPassageReferences({
      client: fakeClient(tables()),
      passageUuids: ['body-2'],
    });
    if ('error' in result) throw new Error(result.error);

    expect(hasNoPassageReferences(result.data)).toBe(true);
  });

  it('reads nothing for no passages', async () => {
    const result = await readPassageReferences({
      client: fakeClient({}, 'passages'),
      passageUuids: [],
    });

    expect('data' in result && hasNoPassageReferences(result.data)).toBe(true);
  });

  it('fails when a read fails', async () => {
    const result = await readPassageReferences({
      client: fakeClient(tables(), 'folio_annotations'),
      passageUuids: ['note'],
    });

    expect(result).toEqual({
      error: 'Failed to read folio annotations: folio_annotations is down',
    });
  });
});

describe('folioAnnotationBlock', () => {
  const refs = (targets: string[]) => ({
    links: [],
    commentMentions: [],
    alignments: [],
    comments: [],
    folioAnnotations: targets.map((target, i) => ({ uuid: `f${i}`, target })),
  });

  it('lets a delete go ahead when no folio annotation names it', () => {
    expect(folioAnnotationBlock(refs([]), [])).toBeNull();
  });

  it('names each blocked passage and its count', () => {
    expect(
      folioAnnotationBlock(refs(['a', 'a', 'b']), [
        { uuid: 'a', label: '1.3' },
        { uuid: 'b', label: '' },
      ]),
    ).toBe(
      'Cannot delete passage 1.3 (2 folio annotations), passage b (1 folio annotation): folio annotations of the Tibetan source point at them, and must be moved or removed first',
    );
  });
});
