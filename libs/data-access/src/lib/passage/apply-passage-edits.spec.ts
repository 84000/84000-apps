import { applyPassageEdits } from './edits';
import type { AnnotationDTO, PassageRowDTO } from '../types';

type Row = Record<string, unknown>;
type Tables = Record<string, Row[]>;

/**
 * An in-memory stand-in for PostgREST, enough for the read and save paths to
 * run unmodified: filters are applied, so a read that asks the wrong relation
 * or filters out a row really does not see it.
 */
class FakeQuery {
  private filters: ((row: Row) => boolean)[] = [];
  private action: 'select' | 'delete' = 'select';
  private from_ = 0;
  private to_ = Infinity;
  private fail = false;

  constructor(
    private readonly tables: Tables,
    private readonly table: string,
    private readonly log: { upserts: Row[][]; deletes: string[][] },
  ) {}

  select() {
    return this;
  }

  delete() {
    this.action = 'delete';
    return this;
  }

  upsert(rows: Row[]) {
    const stored = (this.tables[this.table] ??= []);
    for (const row of rows) {
      const at = stored.findIndex((r) => r.uuid === row.uuid);
      if (at >= 0) stored[at] = { ...stored[at], ...row };
      else stored.push({ ...row });
    }
    if (this.table === 'passage_annotations') this.log.upserts.push(rows);
    return Promise.resolve({ error: null });
  }

  eq(column: string, value: unknown) {
    this.filters.push((row) => row[column] === value);
    return this;
  }

  in(column: string, values: unknown[]) {
    this.filters.push((row) => values.includes(row[column]));
    if (
      this.table === 'passage_annotations' &&
      column === 'uuid' &&
      this.tables.failUuidReads !== undefined
    ) {
      this.fail = true;
    }
    return this;
  }

  not(column: string, operator: string, value: string) {
    if (operator === 'like') {
      const prefix = value.replace(/%$/, '');
      this.filters.push((row) => !String(row[column]).startsWith(prefix));
    } else if (operator === 'in') {
      const values = value.replace(/^\(|\)$/g, '').split(',');
      this.filters.push((row) => !values.includes(String(row[column])));
    } else {
      throw new Error(`unsupported operator ${operator}`);
    }
    return this;
  }

  order() {
    return this;
  }

  range(from: number, to: number) {
    this.from_ = from;
    this.to_ = to;
    this.fail = this.tables.failRanges !== undefined;
    return this;
  }

  then<T>(
    onfulfilled: (
      value:
        | { data: Row[]; error: null }
        | { data: null; error: { message: string } },
    ) => T,
  ) {
    if (this.fail) {
      return Promise.resolve({
        data: null,
        error: { message: 'boom' },
      }).then(onfulfilled);
    }
    const rows = this.tables[this.table] ?? [];
    const matched = rows.filter((row) => this.filters.every((f) => f(row)));
    if (this.action === 'delete') {
      this.tables[this.table] = rows.filter((row) => !matched.includes(row));
      this.log.deletes.push(matched.map((row) => row.uuid as string));
      // As `.delete().select('uuid')`: the rows removed.
      return Promise.resolve({
        data: matched.map((row) => ({ uuid: row.uuid })),
        error: null,
      }).then(onfulfilled);
    }
    const data = matched
      .slice(this.from_, this.to_ + 1)
      .map((row) => ({ ...row }));
    return Promise.resolve({ data, error: null }).then(onfulfilled);
  }
}

const fakeClient = (
  tables: Tables,
  {
    loseResponse = false,
    changedMeanwhile = [] as string[],
  }: { loseResponse?: boolean; changedMeanwhile?: string[] } = {},
) => {
  const log = { upserts: [] as Row[][], deletes: [] as string[][] };
  const upsert = (table: string, rows: Row[]) => {
    const stored = (tables[table] ??= []);
    for (const row of rows) {
      const at = stored.findIndex((r) => r.uuid === row.uuid);
      if (at >= 0) stored[at] = { ...stored[at], ...row };
      else stored.push({ ...row });
    }
  };
  const client = {
    from: (table: string) => new FakeQuery(tables, table, log),
    // The save's commit: refused as the database does when a passage in
    // `changedMeanwhile` was written after the plan read it.
    rpc: (name: string, args: Record<string, Row[] | string[]>) => {
      if (name !== 'apply_passage_save') {
        return Promise.resolve({ error: { message: `unknown rpc ${name}` } });
      }
      if (changedMeanwhile.length) {
        return Promise.resolve({
          data: null,
          error: {
            code: 'PT409',
            hint: 'version',
            details: JSON.stringify(changedMeanwhile),
            message: 'passages changed since they were read',
          },
        });
      }
      // As the database's trigger: a written passage's version moves.
      upsert(
        'passages',
        (args.p_passages as Row[]).map((row) => ({
          ...row,
          version:
            ((tables['passages'] ?? []).find((r) => r.uuid === row.uuid)
              ?.version as number) + 1 || 1,
        })),
      );
      upsert('passages', args.p_labels as Row[]);
      upsert('passage_annotations', args.p_annotations as Row[]);
      if (args.p_annotations.length) {
        log.upserts.push(args.p_annotations as Row[]);
      }
      const gone = args.p_delete_annotations as string[];
      if (gone.length) {
        tables.passage_annotations = (tables.passage_annotations ?? []).filter(
          (row) => !gone.includes(row.uuid as string),
        );
        log.deletes.push(gone);
      }
      return Promise.resolve(
        loseResponse
          ? { data: null, error: { message: 'fetch failed', code: '' } }
          : { data: {}, error: null },
      );
    },
  } as never;
  return { client, log };
};

const WORK = 'w1';
const CONTENT = 'Then the lord [F.90.a] said this';

const passageRow: PassageRowDTO = {
  uuid: 'p1',
  work_uuid: WORK,
  content: CONTENT,
  label: '1.10',
  sort: 548,
  type: 'translation',
  xmlId: 'x-1',
  version: 1,
} as PassageRowDTO;

const annotation = (
  uuid: string,
  type: string,
  start: number,
  end: number,
  content: unknown[] = [],
): AnnotationDTO =>
  ({
    uuid,
    passage_uuid: 'p1',
    type,
    start,
    end,
    content,
    toh: null,
  }) as unknown as AnnotationDTO;

// Stored with a legacy field the domain model does not carry.
const glossary = annotation('a-glossary', 'glossary-instance', 5, 8, [
  { type: 'glossary', uuid: 'g1', glossary_xmlId: 'UT-1' },
  { authority: 'au1' },
]);
const marker = annotation('a-marker', 'deprecated-reference', 14, 22, [
  { title: '[F.90.a]' },
]);
const comment = annotation('a-comment', 'comment', 23, 27, [
  { uuid: 'thread-1' },
]);
const note = annotation('a-note', 'end-note-link', 32, 32, [{ uuid: 'n1' }]);

const draft = () => [glossary, marker, comment, note].map((a) => ({ ...a }));

/** A published snapshot holds no legacy rows and no comments. */
const published = () =>
  draft().filter(
    (a) => a.type !== 'comment' && !a.type.startsWith('deprecated'),
  );

const tablesFor = (publishedRows: AnnotationDTO[]): Tables => ({
  passages: [{ ...passageRow }],
  passage_annotations: draft() as unknown as Row[],
  published_passage_annotations_live: publishedRows as unknown as Row[],
});

const storedUuids = (tables: Tables) =>
  tables.passage_annotations.map((row) => row.uuid).sort();

/** A cut of the stored text at `start`–`end`, naming what it removes. */
const cut = (start: number, end: number) => ({
  op: 'delete-text' as const,
  passageUuid: 'p1',
  start,
  end,
  text: CONTENT.slice(start, end),
});

// Names an annotation that is not there: the passage is saved, nothing changes.
const noOp = [
  { op: 'remove-annotation' as const, passageUuid: 'p1', annotationUuid: 'x' },
];

describe('applyPassageEdits', () => {
  it('keeps a deprecated-reference row it cannot model', async () => {
    const tables = tablesFor(published());
    const { client } = fakeClient(tables);

    const result = await applyPassageEdits({
      client,
      workUuid: WORK,
      edits: noOp,
    });

    expect(result.success).toBe(true);
    expect(storedUuids(tables)).toContain('a-marker');
  });

  it('keeps a comment anchor', async () => {
    const tables = tablesFor(published());
    const { client } = fakeClient(tables);

    await applyPassageEdits({ client, workUuid: WORK, edits: noOp });

    expect(storedUuids(tables)).toContain('a-comment');
  });

  it('keeps every annotation on a work that was never published', async () => {
    const tables = tablesFor([]);
    const { client } = fakeClient(tables);

    await applyPassageEdits({ client, workUuid: WORK, edits: noOp });

    expect(storedUuids(tables)).toEqual(
      ['a-comment', 'a-glossary', 'a-marker', 'a-note'].sort(),
    );
  });

  it('warns when a removal names an annotation that is not there', async () => {
    const { client } = fakeClient(tablesFor(published()));

    const result = await applyPassageEdits({
      client,
      workUuid: WORK,
      edits: noOp,
    });

    expect(result.warnings).toEqual([
      expect.objectContaining({ passageUuid: 'p1' }),
    ]);
  });

  it('moves legacy rows and comments past a cut, and deletes only what was cut', async () => {
    const tables = tablesFor(published());
    const { client, log } = fakeClient(tables);

    // Cut the marker text together with the marker.
    const result = await applyPassageEdits({
      client,
      workUuid: WORK,
      edits: [cut(14, 22)],
    });

    const byUuid = new Map(
      tables.passage_annotations.map((row) => [row.uuid, row]),
    );
    expect([...byUuid.keys()].sort()).toEqual(
      ['a-comment', 'a-glossary', 'a-note'].sort(),
    );
    expect(byUuid.get('a-comment')).toMatchObject({ start: 15, end: 19 });
    expect(byUuid.get('a-note')).toMatchObject({ start: 24, end: 24 });
    expect(log.deletes.flat()).toEqual(['a-marker']);
    expect(result.success).toBe(true);
  });

  it('cuts text in a passage that holds a row already out of range', async () => {
    const tables = tablesFor(published());
    const overrun = annotation('a-overrun', 'span', 2, CONTENT.length + 1, [
      { 'text-style': 'emphasis' },
    ]);
    tables.passage_annotations.push({ ...overrun } as Row);
    const { client, log } = fakeClient(tables);

    const result = await applyPassageEdits({
      client,
      workUuid: WORK,
      edits: [cut(0, 1)],
    });

    expect(result.success).toBe(true);
    expect(result.warnings.map((w) => w.message).join()).toContain('a-overrun');
    expect(log.upserts.flat().map((row) => row.uuid)).not.toContain(
      'a-overrun',
    );
    expect(
      tables.passage_annotations.find((row) => row.uuid === 'a-overrun'),
    ).toEqual(overrun);
  });

  it('moves an annotation without touching anything but its offsets', async () => {
    const link = annotation('a-link', 'internal-link', 23, 27, [
      { type: 'passage' },
      { label: '1.55' },
      { uuid: 'p9' },
      { href: 'UT-9' },
      { 'link-text-lookup': 'passageLabel' },
      { same_work: false },
      { subtype: 'translation' },
      { toh: 'toh847' },
    ]);
    const tables = tablesFor(published());
    tables.passage_annotations.push({ ...link, toh: 'toh145' } as Row);
    const { client } = fakeClient(tables);

    // Cut "Then " — before the glossary instance and the link.
    const result = await applyPassageEdits({
      client,
      workUuid: WORK,
      edits: [cut(0, 5)],
    });

    expect(result.success).toBe(true);
    const row = (uuid: string) =>
      tables.passage_annotations.find((r) => r.uuid === uuid);
    expect(row('a-glossary')).toEqual({ ...glossary, start: 0, end: 3 });
    expect(row('a-link')).toEqual({
      ...link,
      toh: 'toh145',
      start: 18,
      end: 22,
    });
  });

  it('does not rewrite an annotation the edits leave in place', async () => {
    const tables = tablesFor(published());
    const { client, log } = fakeClient(tables);

    await applyPassageEdits({
      client,
      workUuid: WORK,
      edits: [cut(14, 22)],
    });

    const written = log.upserts.flat().map((row) => row.uuid);
    expect(written).not.toContain('a-glossary');
    expect(
      tables.passage_annotations.find((row) => row.uuid === 'a-glossary'),
    ).toEqual(glossary);
  });

  it('writes nothing when the annotation read fails', async () => {
    // A paginated read (the annotation read) fails; the passage read does not.
    const tables: Tables = { ...tablesFor(published()), failRanges: [] };
    const { client, log } = fakeClient(tables);

    const result = await applyPassageEdits({
      client,
      workUuid: WORK,
      edits: [cut(14, 22)],
    });

    expect(result.success).toBe(false);
    expect(tables.passages[0].content).toBe(CONTENT);
    expect(log.deletes).toEqual([]);
  });

  it('writes nothing when the added uuids cannot be looked up', async () => {
    const tables: Tables = { ...tablesFor(published()), failUuidReads: [] };
    const { client } = fakeClient(tables);

    const result = await applyPassageEdits({
      client,
      workUuid: WORK,
      edits: [
        {
          op: 'add-annotation',
          passageUuid: 'p1',
          kind: 'end-note-link',
          start: 13,
          data: { endNote: 'n2' },
        },
        // Already there: skipped with a warning the failure must keep.
        {
          op: 'add-annotation',
          passageUuid: 'p1',
          kind: 'end-note-link',
          start: 32,
          data: { endNote: 'n1' },
        },
      ],
    });

    expect(result.warnings.map((w) => w.message)).toEqual([
      expect.stringContaining('Skipped add-annotation'),
    ]);
    expect(result).toMatchObject({ success: false, applied: false });
    expect(storedUuids(tables)).toEqual([
      'a-comment',
      'a-glossary',
      'a-marker',
      'a-note',
    ]);
  });

  it('saves an added annotation under a fresh uuid', async () => {
    const tables = tablesFor(published());
    const { client } = fakeClient(tables);

    await applyPassageEdits({
      client,
      workUuid: WORK,
      edits: [
        {
          op: 'add-annotation',
          passageUuid: 'p1',
          kind: 'end-note-link',
          start: 13,
          data: { endNote: 'n2' },
        },
      ],
    });

    const added = tables.passage_annotations.filter(
      (row) => row.type === 'end-note-link' && row.start === 13,
    );
    expect(added).toHaveLength(1);
    expect(added[0].uuid).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
    expect(storedUuids(tables)).toEqual(
      expect.arrayContaining(['a-comment', 'a-glossary', 'a-marker', 'a-note']),
    );
  });

  it('does not take back an added annotation an edit moved to another passage', async () => {
    const tables = tablesFor(published());
    tables.passages.push({ ...passageRow, uuid: 'p2', sort: 549 });
    const { client } = fakeClient(tables);
    const add = {
      op: 'add-annotation' as const,
      passageUuid: 'p1',
      kind: 'end-note-link',
      start: 13,
      data: { endNote: 'n2' },
    };
    const addedOn = (passageUuid: string) =>
      tables.passage_annotations.filter(
        (row) =>
          row.passage_uuid === passageUuid &&
          row.type === 'end-note-link' &&
          row.start === 13,
      );

    await applyPassageEdits({ client, workUuid: WORK, edits: [add] });
    const [first] = addedOn('p1');
    // Split off onto p2, keeping its uuid.
    first.passage_uuid = 'p2';

    const result = await applyPassageEdits({
      client,
      workUuid: WORK,
      edits: [add],
    });

    expect(result.success).toBe(true);
    expect(addedOn('p2').map((row) => row.uuid)).toEqual([first.uuid]);
    expect(addedOn('p1')).toHaveLength(1);
    expect(addedOn('p1')[0].uuid).not.toBe(first.uuid);
  });

  it('replaces an annotation removed and re-added at the same range', async () => {
    const tables = tablesFor(published());
    const { client } = fakeClient(tables);

    await applyPassageEdits({
      client,
      workUuid: WORK,
      edits: [
        {
          op: 'remove-annotation',
          passageUuid: 'p1',
          annotationUuid: 'a-note',
        },
        {
          op: 'add-annotation',
          passageUuid: 'p1',
          kind: 'end-note-link',
          start: 32,
          data: { endNote: 'n2' },
        },
      ],
    });

    const notes = tables.passage_annotations.filter(
      (row) => row.type === 'end-note-link',
    );
    expect(notes).toHaveLength(1);
    expect(notes[0].uuid).not.toBe('a-note');
    expect(notes[0]).toMatchObject({ start: 32, end: 32 });
  });

  it('removes an annotation named by uuid', async () => {
    const tables = tablesFor(published());
    const { client } = fakeClient(tables);

    await applyPassageEdits({
      client,
      workUuid: WORK,
      edits: [
        {
          op: 'remove-annotation',
          passageUuid: 'p1',
          annotationUuid: 'a-marker',
        },
      ],
    });

    expect(storedUuids(tables)).toEqual(
      ['a-comment', 'a-glossary', 'a-note'].sort(),
    );
  });

  it('refuses a cut whose text is not there, writing nothing', async () => {
    const tables = tablesFor(published());
    const { client, log } = fakeClient(tables);

    const result = await applyPassageEdits({
      client,
      workUuid: WORK,
      edits: [{ ...cut(14, 22), text: '[F.91.a]' }],
    });

    expect(result).toMatchObject({ success: false, applied: false });
    expect(result.error).toContain('re-read the passage');
    expect(tables.passages[0].content).toBe(CONTENT);
    expect(log.upserts).toEqual([]);
  });

  it('refuses the same cut a second time', async () => {
    const tables = tablesFor(published());
    const { client, log } = fakeClient(tables);
    const apply = () =>
      applyPassageEdits({ client, workUuid: WORK, edits: [cut(14, 22)] });

    expect((await apply()).applied).toBe(true);
    const again = await apply();
    expect(again).toMatchObject({ success: false, applied: false });
    expect(again.error).toMatch(/expected .* but found/);
    expect(log.upserts).toHaveLength(1);
    expect(tables.passages[0].content).toBe(
      CONTENT.slice(0, 14) + CONTENT.slice(22),
    );
  });

  it('moves a row of a type editors never load exactly with the cut', async () => {
    const tables = tablesFor(published());
    tables.passage_annotations.push({
      ...annotation('a-quote', 'quote', 28, 32),
    } as Row);
    const { client } = fakeClient(tables);

    await applyPassageEdits({ client, workUuid: WORK, edits: [cut(14, 22)] });

    expect(
      tables.passage_annotations.find((row) => row.uuid === 'a-quote'),
    ).toMatchObject({ start: 20, end: 24 });
  });

  it('skips an add identical to an annotation already there', async () => {
    const tables = tablesFor(published());
    const { client } = fakeClient(tables);
    const add = {
      op: 'add-annotation' as const,
      passageUuid: 'p1',
      kind: 'end-note-link',
      start: 32,
      data: { endNote: 'n1' },
    };

    const result = await applyPassageEdits({
      client,
      workUuid: WORK,
      edits: [add, add],
    });

    expect(result.success).toBe(true);
    expect(
      tables.passage_annotations.filter((row) => row.type === 'end-note-link'),
    ).toHaveLength(1);
    expect(result.warnings.map((w) => w.message)).toEqual([
      expect.stringContaining('Skipped add-annotation'),
      expect.stringContaining('Skipped add-annotation'),
    ]);
  });

  it('matches a stored row written with another key set as the same add', async () => {
    const tables = tablesFor(published());
    tables.passage_annotations = tables.passage_annotations.map((row) =>
      row.uuid === 'a-note'
        ? { ...row, content: [{ uuid: 'n1' }, { label: '3' }] }
        : row,
    );
    const { client } = fakeClient(tables);

    const result = await applyPassageEdits({
      client,
      workUuid: WORK,
      edits: [
        {
          op: 'add-annotation',
          passageUuid: 'p1',
          kind: 'end-note-link',
          start: 32,
          data: { endNote: 'n1' },
        },
      ],
    });

    expect(result.success).toBe(true);
    expect(
      tables.passage_annotations.filter((row) => row.type === 'end-note-link'),
    ).toHaveLength(1);
    expect(result.warnings.map((w) => w.message)).toEqual([
      expect.stringContaining('Skipped add-annotation'),
    ]);
  });

  it('reports a write whose response was lost as applied unknown', async () => {
    const tables = tablesFor(published());
    const { client } = fakeClient(tables, { loseResponse: true });

    const result = await applyPassageEdits({
      client,
      workUuid: WORK,
      edits: [cut(14, 22)],
    });

    expect(result).toMatchObject({ success: false, applied: 'unknown' });
  });

  it('refuses a write when a passage changed after the plan read it, telling the caller to re-read', async () => {
    const tables = tablesFor(published());
    const { client, log } = fakeClient(tables, { changedMeanwhile: ['p1'] });

    const result = await applyPassageEdits({
      client,
      workUuid: WORK,
      edits: [cut(14, 22)],
    });

    expect(result).toMatchObject({
      success: false,
      applied: false,
      conflict: { passageUuids: ['p1'] },
    });
    expect(result.error).toContain('re-read those passages');
    expect(log.upserts).toEqual([]);
  });
});
