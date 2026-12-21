import { version as uuidVersion } from 'uuid';
import { savePassagesWithDeletions } from './save';
import {
  fetchReplaceAnnotations,
  fetchReplaceRows,
} from './replace-persistence';
import { replacePassageText } from '../replace';
import {
  findMovedImportPassages,
  normalizeImportOperations,
  upsertPassagesFromPreview,
} from '../import-preview';
import {
  annotationsFromDTO,
  type Annotation,
  type AnnotationDTO,
  type Passage,
  type PassageRowDTO,
} from '../types';

type TableName =
  | 'passages'
  | 'passage_annotations'
  | 'comments'
  | 'folio_annotations'
  | 'folio_annotations_passage_alignments';

/**
 * Operation names recorded in `state.ops` and accepted by `state.failOn`:
 * - rpc:shift_passage_sorts / rpc:apply_passage_save
 * - select:passages / select:passages:labels / select:passages:sorts /
 *   select:passages:deleted / select:passages:saved / select:annotations /
 *   select:annotations:endnote-refs
 * - the statements `apply_passage_save` runs, in its order:
 *   upsert:passages / upsert:passages:labels / upsert:annotations /
 *   delete:annotations / delete:annotations:by-passage / delete:passages.
 *   A failure in any of them rolls the whole call back.
 */
type FakeState = {
  annotations: AnnotationDTO[];
  deletedAnnotationUuids: string[];
  deletedPassageUuids: string[];
  passageUpserts: PassageRowDTO[][];
  labelUpserts: { uuid: string; label: string }[][];
  passages: PassageRowDTO[];
  annotationUpserts: AnnotationDTO[][];
  ops: string[];
  failOn?: Partial<Record<string, string>>;
  /** Rows a delete silently skips, as row-level security does. */
  protectedUuids: Set<string>;
  /** Annotations removed by someone else just before any delete runs. */
  vanishOnDelete: Set<string>;
  /** The longest `in` list any request carried. */
  maxInLength: number;
  /** `apply_passage_save` commits, but its response is lost. */
  loseCommitResponse?: boolean;
  /** Every `apply_passage_save` call's arguments. */
  commits: ApplyArgs[];
};

type ApplyArgs = {
  p_passages: PassageRowDTO[];
  p_labels: { uuid: string; label: string }[];
  p_annotations: AnnotationDTO[];
  p_delete_annotations: string[];
  p_delete_passages: string[];
};

/** A failure as Postgres reports it: with a SQLSTATE. */
const failResult = (state: FakeState, op: string) => {
  const message = state.failOn?.[op];
  return message ? { message, code: 'P0001' } : null;
};

class Raise extends Error {
  constructor(
    message: string,
    readonly code = 'P0001',
  ) {
    super(message);
  }
}

/** `apply_passage_save`, applied to a copy of the state that replaces it only if every statement succeeds. */
const applyPassageSave = (state: FakeState, args: ApplyArgs) => {
  state.commits.push(args);
  // Another save got there first, and committed.
  state.annotations = state.annotations.filter(
    (row) => !state.vanishOnDelete.has(row.uuid),
  );
  let passages = [...state.passages];
  let annotations = [...state.annotations];
  const deletedAnnotations: string[] = [];
  const deletedPassages: string[] = [];
  const statement = (op: string, rows: unknown[]) => {
    if (rows.length === 0) return false;
    state.ops.push(op);
    const error = failResult(state, op);
    if (error) throw new Raise(error.message);
    return true;
  };
  const permitted = (uuid: string) => !state.protectedUuids.has(uuid);
  try {
    if (statement('upsert:passages', args.p_passages)) {
      passages = upsertInto(passages, args.p_passages);
    }
    if (statement('upsert:passages:labels', args.p_labels)) {
      const byUuid = new Map(args.p_labels.map((row) => [row.uuid, row.label]));
      const found = passages.filter((row) => byUuid.has(row.uuid)).length;
      if (found !== byUuid.size) {
        throw new Raise(`relabelled ${found} of ${byUuid.size} passages`);
      }
      passages = passages.map((row) =>
        byUuid.has(row.uuid)
          ? { ...row, label: byUuid.get(row.uuid) as string }
          : row,
      );
    }
    if (statement('upsert:annotations', args.p_annotations)) {
      annotations = upsertInto(annotations, args.p_annotations);
    }
    if (statement('delete:annotations', args.p_delete_annotations)) {
      const removed = annotations
        .filter((row) => args.p_delete_annotations.includes(row.uuid))
        .map((row) => row.uuid)
        .filter(permitted);
      if (removed.length !== args.p_delete_annotations.length) {
        throw new Raise(
          `deleted ${removed.length} of ${args.p_delete_annotations.length} annotations`,
        );
      }
      deletedAnnotations.push(...removed);
      annotations = annotations.filter((row) => !removed.includes(row.uuid));
    }
    if (statement('delete:annotations:by-passage', args.p_delete_passages)) {
      const removed = annotations
        .filter((row) =>
          args.p_delete_passages.includes(row.passage_uuid ?? ''),
        )
        .map((row) => row.uuid)
        .filter(permitted);
      deletedAnnotations.push(...removed);
      annotations = annotations.filter((row) => !removed.includes(row.uuid));
    }
    if (statement('delete:passages', args.p_delete_passages)) {
      // The annotation foreign key is ON DELETE RESTRICT.
      if (
        annotations.some((row) =>
          args.p_delete_passages.includes(row.passage_uuid ?? ''),
        )
      ) {
        throw new Raise('violates foreign key constraint', '23503');
      }
      const removed = passages
        .map((row) => row.uuid)
        .filter((uuid) => args.p_delete_passages.includes(uuid))
        .filter(permitted);
      if (removed.length !== args.p_delete_passages.length) {
        throw new Raise(
          `deleted ${removed.length} of ${args.p_delete_passages.length} passages`,
        );
      }
      deletedPassages.push(...removed);
      passages = passages.filter((row) => !removed.includes(row.uuid));
    }
  } catch (error) {
    const { message, code } = error as Raise;
    return { data: null, error: { message, code } };
  }
  state.passages = passages;
  state.annotations = annotations;
  if (args.p_passages.length) state.passageUpserts.push(args.p_passages);
  if (args.p_labels.length) state.labelUpserts.push(args.p_labels);
  if (args.p_annotations.length) {
    state.annotationUpserts.push(args.p_annotations);
  }
  state.deletedAnnotationUuids.push(...deletedAnnotations);
  state.deletedPassageUuids.push(...deletedPassages);
  return state.loseCommitResponse
    ? { data: null, error: { message: 'fetch failed', code: '' } }
    : { data: {}, error: null };
};

/** Rows after an upsert: matching uuids replaced, the rest appended. */
const upsertInto = <T extends { uuid: string }>(stored: T[], rows: T[]) => {
  const byUuid = new Map(rows.map((row) => [row.uuid, row]));
  const kept = stored.map((row) => byUuid.get(row.uuid) ?? row);
  const storedUuids = new Set(stored.map((row) => row.uuid));
  return [...kept, ...rows.filter((row) => !storedUuids.has(row.uuid))];
};

/** PostgREST returns at most this many rows when no range is given. */
const MAX_ROWS = 1000;

class FakeQueryBuilder {
  private inColumn?: string;
  private inValues: string[] = [];
  private eqType?: string;
  private eqWorkUuid?: string;
  private rangeFrom?: number;
  private rangeTo?: number;
  private filterContentUuid?: string;

  constructor(
    private readonly state: FakeState,
    private readonly table: TableName,
  ) {}

  private columns?: string;

  select(columns?: string) {
    this.columns = columns;
    return this;
  }

  in(column: string, values: string[]) {
    this.inColumn = column;
    this.inValues = values;
    this.state.maxInLength = Math.max(this.state.maxInLength, values.length);
    return this;
  }

  not() {
    return this;
  }

  eq(column: string, value: string) {
    if (column === 'type') {
      this.eqType = value;
    }
    if (column === 'work_uuid') {
      this.eqWorkUuid = value;
    }
    return this;
  }

  filter(column: string, op: string, value: string) {
    if (column === 'content' && op === 'cs') {
      try {
        const parsed = JSON.parse(value) as Array<{ uuid?: string }>;
        this.filterContentUuid = parsed[0]?.uuid;
      } catch {
        // ignore malformed filter values in the fake client
      }
    }
    return this;
  }

  neq() {
    return this;
  }

  order() {
    return this;
  }

  range(from: number, to: number) {
    this.rangeFrom = from;
    this.rangeTo = to;
    return this;
  }

  private paged<T>(rows: T[]): T[] {
    return this.rangeFrom === undefined
      ? rows.slice(0, MAX_ROWS)
      : rows.slice(this.rangeFrom, (this.rangeTo as number) + 1);
  }

  private opName(): string {
    if (this.table === 'passages') {
      if (this.columns === 'uuid, sort') return 'select:passages:sorts';
      if (this.columns === 'uuid, sort, label, toh, type') {
        return 'select:passages:labels';
      }
      if (this.columns === 'uuid, sort, label, work_uuid') {
        return 'select:passages:deleted';
      }
      return this.columns?.startsWith('uuid, work_uuid')
        ? 'select:passages:saved'
        : 'select:passages';
    }
    if (this.table !== 'passage_annotations') return `select:${this.table}`;
    return this.filterContentUuid
      ? 'select:annotations:endnote-refs'
      : 'select:annotations';
  }

  then<TResult1 = unknown, TResult2 = never>(
    onfulfilled?:
      | ((value: {
          data: unknown[] | null;
          error: { message: string } | null;
        }) => TResult1 | PromiseLike<TResult1>)
      | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ) {
    return Promise.resolve(this.execute()).then(onfulfilled, onrejected);
  }

  private execute() {
    const op = this.opName();
    this.state.ops.push(op);
    const error = failResult(this.state, op);
    if (error) {
      return { data: null, error };
    }
    // Nothing in these tests is aligned, commented or folio-annotated.
    if (this.table !== 'passages' && this.table !== 'passage_annotations') {
      return { data: [], error: null };
    }

    if (this.table === 'passage_annotations') {
      if (this.filterContentUuid) {
        return {
          data: this.paged(
            this.state.annotations.filter(
              (annotation) =>
                (!this.eqType || annotation.type === this.eqType) &&
                Array.isArray(annotation.content) &&
                annotation.content.some(
                  (entry) =>
                    (entry as { uuid?: string })?.uuid ===
                    this.filterContentUuid,
                ),
            ),
          ),
          error: null,
        };
      }
      return {
        data: this.paged(
          this.state.annotations
            .filter(
              (annotation) => !this.eqType || annotation.type === this.eqType,
            )
            .filter((annotation) =>
              this.inValues.includes(
                (this.inColumn === 'uuid'
                  ? annotation.uuid
                  : annotation.passage_uuid) ?? '',
              ),
            )
            .sort(
              (a, b) =>
                (a.passage_uuid ?? '').localeCompare(b.passage_uuid ?? '') ||
                a.uuid.localeCompare(b.uuid),
            ),
        ),
        error: null,
      };
    }

    if (op === 'select:passages:labels') {
      return {
        data: this.paged(
          this.state.passages
            .filter(
              (passage) =>
                passage.work_uuid === this.eqWorkUuid && passage.label,
            )
            .sort((a, b) => a.sort - b.sort || a.uuid.localeCompare(b.uuid)),
        ),
        error: null,
      };
    }

    return {
      data: this.inColumn
        ? this.state.passages.filter((passage) =>
            this.inValues.includes(passage.uuid),
          )
        : [],
      error: null,
    };
  }
}

const createFakeClient = (state: FakeState) =>
  ({
    from: (table: TableName) => new FakeQueryBuilder(state, table),
    rpc: (
      name: string,
      args?: { p_work_uuid?: string; p_from_sort?: number; p_delta?: number },
    ) => {
      const op = `rpc:${name}`;
      state.ops.push(op);
      const error = failResult(state, op);
      if (!error && name === 'apply_passage_save') {
        return Promise.resolve(
          applyPassageSave(state, args as unknown as ApplyArgs),
        );
      }
      if (!error && name === 'shift_passage_sorts' && args) {
        // The migration's rule: the contiguous run of distinct sorts starting
        // at `p_from_sort` moves up by `p_delta`.
        const inWork = state.passages.filter(
          (row) => row.work_uuid === args.p_work_uuid,
        );
        const occupied = new Set(inWork.map((row) => row.sort));
        let end = args.p_from_sort as number;
        while (occupied.has(end)) end++;
        state.passages = state.passages.map((row) =>
          row.work_uuid === args.p_work_uuid &&
          row.sort >= (args.p_from_sort as number) &&
          row.sort < end
            ? { ...row, sort: row.sort + (args.p_delta as number) }
            : row,
        );
      }
      return Promise.resolve({ error });
    },
  }) as never;

const createState = ({
  annotations = [],
  passages = [],
  failOn,
  protectedUuids = [],
}: {
  annotations?: AnnotationDTO[];
  passages?: PassageRowDTO[];
  failOn?: Partial<Record<string, string>>;
  protectedUuids?: string[];
}): FakeState => ({
  annotations,
  deletedAnnotationUuids: [],
  deletedPassageUuids: [],
  passageUpserts: [],
  labelUpserts: [],
  passages,
  annotationUpserts: [],
  ops: [],
  failOn,
  protectedUuids: new Set(protectedUuids),
  vanishOnDelete: new Set(),
  maxInLength: 0,
  commits: [],
});

const passage: Passage = {
  uuid: 'passage-1',
  workUuid: 'work-1',
  content: 'Body text',
  label: '1',
  sort: 1,
  type: 'translation',
  annotations: [
    {
      uuid: 'annotation-1',
      passageUuid: 'passage-1',
      start: 0,
      end: 9,
      type: 'paragraph',
    },
  ],
};

const passageRow: PassageRowDTO = {
  uuid: 'passage-1',
  work_uuid: 'work-1',
  content: 'Body text',
  label: '1',
  sort: 1,
  type: 'translation',
};

const annotationRow: AnnotationDTO = {
  uuid: 'annotation-1',
  passage_uuid: 'passage-1',
  start: 0,
  end: 9,
  type: 'paragraph',
  content: [],
};

describe('savePassagesWithDeletions', () => {
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('does not upsert unchanged passage or annotation rows', async () => {
    const state = createState({
      annotations: [annotationRow],
      passages: [passageRow],
    });

    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [passage],
    });

    expect(result.success).toBe(true);
    expect(state.passageUpserts).toEqual([]);
    expect(state.annotationUpserts).toEqual([]);
    expect(state.deletedAnnotationUuids).toEqual([]);
  });

  it('upserts only changed annotations for dirty passages', async () => {
    const state = createState({
      annotations: [{ ...annotationRow, end: 4 }],
      passages: [passageRow],
    });

    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [passage],
    });

    expect(result.success).toBe(true);
    expect(state.passageUpserts).toEqual([]);
    // Complete rows: an absent `toh` is written as null, not omitted.
    expect(state.annotationUpserts).toEqual([
      [{ ...annotationRow, toh: null }],
    ]);
    expect(state.deletedAnnotationUuids).toEqual([]);
  });

  it('deletes annotations omitted from a saved dirty passage', async () => {
    const state = createState({
      annotations: [
        annotationRow,
        { ...annotationRow, uuid: 'annotation-2', start: 5, end: 9 },
      ],
      passages: [passageRow],
    });

    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [passage],
    });

    expect(result.success).toBe(true);
    expect(state.annotationUpserts).toEqual([]);
    expect(state.deletedAnnotationUuids).toEqual(['annotation-2']);
  });

  it('supports delete-only saves without passage or annotation upserts', async () => {
    const state = createState({
      annotations: [annotationRow],
      passages: [passageRow],
    });

    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [],
      deletedUuids: ['passage-1'],
    });

    expect(result.success).toBe(true);
    expect(result.deletedCount).toBe(1);
    expect(state.passageUpserts).toEqual([]);
    expect(state.annotationUpserts).toEqual([]);
    expect(state.deletedAnnotationUuids).toEqual(['annotation-1']);
    expect(state.deletedPassageUuids).toEqual(['passage-1']);
  });

  it('does not range-check a link it deletes for citing a deleted note', async () => {
    const link: AnnotationDTO = {
      uuid: 'ref-1',
      passage_uuid: 'passage-1',
      start: 9,
      end: 9,
      type: 'end-note-link',
      content: [{ uuid: 'endnote-1' }],
    };
    const state = createState({
      annotations: [link],
      passages: [
        passageRow,
        {
          ...passageRow,
          uuid: 'endnote-1',
          type: 'endnotes',
          sort: 5,
          label: '',
        },
      ],
    });

    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [{ ...passage, content: 'Body', annotations: [] }],
      rawAnnotations: { 'passage-1': [link] },
      deletedUuids: ['endnote-1'],
    });

    expect(result.success).toBe(true);
    expect(state.deletedAnnotationUuids).toEqual(['ref-1']);
  });

  it('cascades deletion of endnote-link references on other passages', async () => {
    const referencingAnnotation: AnnotationDTO = {
      uuid: 'ref-1',
      passage_uuid: 'passage-translation',
      start: 9,
      end: 9,
      type: 'end-note-link',
      content: [{ uuid: 'endnote-1' }],
    };

    const endnoteRow: PassageRowDTO = {
      uuid: 'endnote-1',
      work_uuid: 'work-1',
      content: 'Note text',
      label: '1',
      sort: 5,
      type: 'endnotes',
    };

    const state = createState({
      annotations: [referencingAnnotation],
      passages: [endnoteRow],
    });

    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [],
      deletedUuids: ['endnote-1'],
    });

    expect(result.success).toBe(true);
    expect(result.deletedCount).toBe(1);
    expect(state.deletedPassageUuids).toEqual(['endnote-1']);
    // The reference lives on a different passage, so it is only removed via
    // the content-containment cascade, not the delete-by-passage_uuid pass.
    expect(state.deletedAnnotationUuids).toEqual(['ref-1']);
  });
});

describe('savePassagesWithDeletions sort shifts', () => {
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const row = (uuid: string, sort: number): PassageRowDTO => ({
    uuid,
    work_uuid: 'work-1',
    content: uuid,
    label: uuid,
    sort,
    type: 'translation',
  });
  const edited = (uuid: string, sort: number): Passage => ({
    uuid,
    workUuid: 'work-1',
    content: `${uuid} edited`,
    label: uuid,
    sort,
    type: 'translation',
    annotations: [],
  });

  // Rows are read before the shift. Writing an edited passage's pre-shift
  // sort back over the shifted one tied it with the new passage.
  it('keeps the shifted sort of an edited passage inside the shifted run', async () => {
    const state = createState({
      passages: [row('a', 169), row('b', 170), row('c', 171)],
    });

    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [edited('b', 170), edited('new', 170)],
    });

    expect(result.success).toBe(true);
    const upserted = new Map(
      state.passageUpserts.flat().map((upsert) => [upsert.uuid, upsert.sort]),
    );
    expect(upserted.get('new')).toBe(170);
    expect(upserted.get('b')).toBe(171);
  });

  it('fails the save when the shifted sorts cannot be read', async () => {
    const state = createState({
      passages: [row('a', 169), row('b', 170)],
      failOn: { 'select:passages:sorts': 'read failed' },
    });

    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [edited('b', 170), edited('new', 170)],
    });

    expect(result.success).toBe(false);
    expect(state.passageUpserts).toEqual([]);
  });

  it('does not re-read sorts when nothing is inserted', async () => {
    const state = createState({ passages: [row('a', 169)] });

    await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [edited('a', 169)],
    });

    expect(state.ops).not.toContain('select:passages:sorts');
  });

  // A client holding a sort from before a shift (a retry after a failed
  // save, or a neighbour it never reloaded) must not move the passage back.
  it('keeps the stored sort of an existing passage whatever the client sent', async () => {
    const state = createState({
      passages: [row('a', 169), row('b', 170), row('c', 180)],
    });

    await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [edited('c', 175), edited('new', 170)],
    });

    const upserted = new Map(
      state.passageUpserts.flat().map((upsert) => [upsert.uuid, upsert.sort]),
    );
    expect(upserted.get('new')).toBe(170);
    expect(upserted.get('c')).toBe(180);
  });

  it('does not tie a retried passage with the one a failed save made room for', async () => {
    const state = createState({
      passages: [row('b', 1), row('c', 2)],
      failOn: { 'upsert:passages': 'commit failed' },
    });
    const save = () =>
      savePassagesWithDeletions({
        client: createFakeClient(state),
        passages: [edited('b', 1), edited('x', 1)],
      });

    expect((await save()).success).toBe(false);
    state.failOn = undefined;
    expect((await save()).success).toBe(true);

    const sorts = new Map(state.passages.map((r) => [r.uuid, r.sort]));
    state.passageUpserts.flat().forEach((r) => sorts.set(r.uuid, r.sort));
    expect(sorts.get('x')).toBe(1);
    expect(sorts.get('b')).toBe(2);
  });

  it('does not move a passage the client last saw before a shift', async () => {
    const state = createState({ passages: [row('b', 1)] });
    await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [edited('x', 1)],
    });
    // The client never reloaded b, so still holds sort 1.
    await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [{ ...edited('b', 1), content: 'b again' }],
    });

    const bUpserts = state.passageUpserts.flat().filter((r) => r.uuid === 'b');
    expect(bUpserts.map((r) => r.sort)).toEqual([2]);
  });
});

describe('savePassagesWithDeletions placing new passages', () => {
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const row = (uuid: string, sort: number): PassageRowDTO => ({
    uuid,
    work_uuid: 'work-1',
    content: uuid,
    label: uuid,
    sort,
    type: 'translation',
  });
  const created = (uuid: string, sort: number): Passage => ({
    uuid,
    workUuid: 'work-1',
    content: `${uuid} new`,
    label: uuid,
    sort,
    type: 'translation',
    annotations: [],
  });

  /** Every row after the save, in stored order, as `uuid:sort`. */
  const stored = (state: FakeState) => {
    const rows = new Map(state.passages.map((r) => [r.uuid, r.sort]));
    state.passageUpserts.flat().forEach((r) => rows.set(r.uuid, r.sort));
    return [...rows.entries()]
      .sort((a, b) => a[1] - b[1])
      .map(([uuid, sort]) => `${uuid}:${sort}`);
  };

  const dense = () =>
    createState({
      passages: [row('p', 170), row('q', 171), row('r', 172), row('s', 176)],
    });

  // Two consecutive splits of p. Without anchors this ended with n2 and q
  // both at 172.
  it('places a run of new passages after the passage they follow', async () => {
    const state = dense();
    await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [created('n1', 171), created('n2', 172)],
      anchors: { n1: { after: 'p' }, n2: { after: 'p' } },
    });
    expect(stored(state)).toEqual([
      'p:170',
      'n1:171',
      'n2:172',
      'q:173',
      'r:174',
      's:176',
    ]);
  });

  // The same sorts as the case above, a different intent: one after p, one
  // after q.
  it('tells apart new passages after neighbouring passages', async () => {
    const state = dense();
    await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [created('a', 171), created('b', 172)],
      anchors: { a: { after: 'p' }, b: { after: 'q' } },
    });
    expect(stored(state)).toEqual([
      'p:170',
      'a:171',
      'q:172',
      'b:173',
      'r:174',
      's:176',
    ]);
  });

  it('places a new passage with nothing saved before it where it was sent', async () => {
    const state = dense();
    await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [created('first', 170)],
      anchors: { first: null },
    });
    expect(stored(state)).toEqual([
      'first:170',
      'p:171',
      'q:172',
      'r:173',
      's:176',
    ]);
  });

  it('places a new passage first in its section before the passage it precedes', async () => {
    const state = dense();
    await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [created('first', 999)],
      anchors: { first: { before: 'q' } },
    });
    expect(stored(state)).toEqual([
      'p:170',
      'first:171',
      'q:172',
      'r:173',
      's:176',
    ]);
  });

  // One group for every unanchored passage packed a new endnote and a new
  // bibliography passage together, three hundred sorts from the second.
  it('keeps unanchored passages apart, each at its own sort', async () => {
    const state = createState({
      passages: [row('t', 170), row('u', 171), row('b1', 500)],
    });
    await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [created('e', 171), created('bib', 500)],
      anchors: { e: null, bib: null },
    });
    expect(stored(state)).toEqual([
      't:170',
      'e:171',
      'u:172',
      'bib:500',
      'b1:501',
    ]);
  });

  // Per-text variants of one note share a sort. Placing after each gave
  // both new passages the slot after it.
  it('does not give two anchors sharing a sort the same slot', async () => {
    const state = createState({
      passages: [row('a', 305), row('b', 305), row('c', 306)],
    });
    await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [created('x', 306), created('y', 306)],
      anchors: { x: { after: 'a' }, y: { after: 'b' } },
    });
    expect(stored(state)).toEqual([
      'a:305',
      'b:305',
      'x:306',
      'y:307',
      'c:308',
    ]);
  });

  // The last body passage and the first endnote, each gaining a neighbour
  // in the gap between them. Placed before-group first, the new body
  // passage landed after the new endnote.
  it('puts a passage after one ahead of a passage before the next', async () => {
    const state = createState({
      passages: [row('last', 170), row('note', 171)],
    });
    await savePassagesWithDeletions({
      client: createFakeClient(state),
      // The endnote first, as a spine holding the Endnotes tab first sends it.
      passages: [created('newNote', 171), created('newBody', 171)],
      anchors: { newNote: { before: 'note' }, newBody: { after: 'last' } },
    });
    expect(stored(state)).toEqual([
      'last:170',
      'newBody:171',
      'newNote:172',
      'note:173',
    ]);
  });

  it('makes room for more passages than the gap after the anchor', async () => {
    const state = createState({
      passages: [row('p', 170), row('q', 171), row('r', 173)],
    });
    await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [created('n1', 171), created('n2', 172), created('n3', 173)],
      anchors: {
        n1: { after: 'p' },
        n2: { after: 'p' },
        n3: { after: 'p' },
      },
    });
    expect(stored(state)).toEqual([
      'p:170',
      'n1:171',
      'n2:172',
      'n3:173',
      'q:174',
      'r:175',
    ]);
  });

  it('falls back to the sent sort when the anchor is not stored', async () => {
    const state = dense();
    await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [created('n', 172)],
      anchors: { n: { after: 'missing' } },
    });
    expect(stored(state)).toEqual([
      'p:170',
      'q:171',
      'n:172',
      'r:173',
      's:176',
    ]);
  });

  it('keeps the old placement when a new passage has no anchor given', async () => {
    const state = dense();
    await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [created('n1', 171)],
      anchors: {},
    });
    expect(stored(state)).toEqual([
      'p:170',
      'n1:171',
      'q:172',
      'r:173',
      's:176',
    ]);
  });
});

describe('savePassagesWithDeletions moving passages', () => {
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const row = (
    uuid: string,
    sort: number,
    label = '',
    type = 'translation',
  ): PassageRowDTO => ({
    uuid,
    work_uuid: 'work-1',
    content: uuid,
    label,
    sort,
    type,
  });
  const sent = (from: PassageRowDTO, label = from.label ?? ''): Passage => ({
    uuid: from.uuid,
    workUuid: 'work-1',
    content: from.content,
    label,
    sort: from.sort,
    type: from.type as Passage['type'],
    annotations: [],
  });

  /** Every row after the save, in stored order, as `uuid:label`. */
  const order = (state: FakeState) => {
    const rows = new Map(state.passages.map((r) => [r.uuid, r]));
    state.passageUpserts.flat().forEach((r) => rows.set(r.uuid, r));
    state.labelUpserts.flat().forEach(({ uuid, label }) => {
      const stored = rows.get(uuid);
      if (stored) rows.set(uuid, { ...stored, label });
    });
    return [...rows.values()]
      .sort((a, b) => a.sort - b.sort)
      .map((r) => `${r.uuid}:${r.label}`);
  };

  const four = () =>
    createState({
      annotations: [],
      passages: [
        row('a', 1, '1'),
        row('b', 2, '2'),
        row('c', 3, '3'),
        row('d', 4, '4'),
      ],
    });

  it('keeps a comment anchor added elsewhere to a moved passage', async () => {
    const state = four();
    state.annotations.push({
      ...annotationRow,
      uuid: 'remote-comment',
      passage_uuid: 'a',
      type: 'comment',
      start: 0,
      end: 1,
      content: [{ uuid: 'c-1' }],
    });
    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [sent(state.passages[0], '3')],
      moves: { a: { after: 'c' } },
      knownCommentAnnotationUuids: [],
    });

    expect(result.success).toBe(true);
    expect(order(state)).toEqual(['b:1', 'c:2', 'a:3', 'd:4']);
    expect(state.deletedAnnotationUuids).toEqual([]);
    expect(
      state.annotations.find((row) => row.uuid === 'remote-comment'),
    ).toMatchObject({ passage_uuid: 'a', start: 0, end: 1 });
  });

  it('deletes a comment anchor the editor loaded and removed from a moved passage', async () => {
    const state = four();
    state.annotations.push({
      ...annotationRow,
      uuid: 'known-comment',
      passage_uuid: 'a',
      type: 'comment',
      start: 0,
      end: 1,
      content: [{ uuid: 'c-1' }],
    });
    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [sent(state.passages[0], '3')],
      moves: { a: { after: 'c' } },
      knownCommentAnnotationUuids: ['known-comment'],
    });

    expect(result.success).toBe(true);
    expect(order(state)).toEqual(['b:1', 'c:2', 'a:3', 'd:4']);
    expect(state.deletedAnnotationUuids).toEqual(['known-comment']);
  });

  it('moves a passage and renumbers both places in one commit', async () => {
    const state = four();
    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [sent(state.passages[0], '3')],
      moves: { a: { after: 'c' } },
    });

    expect(result.success).toBe(true);
    expect(order(state)).toEqual(['b:1', 'c:2', 'a:3', 'd:4']);
    expect(state.commits).toHaveLength(1);
    expect(state.commits[0]).toMatchObject({
      p_passages: [expect.objectContaining({ uuid: 'a', label: '3' })],
      p_delete_passages: [],
    });
  });

  it('refuses a move that leaves a child passage behind', async () => {
    const state = createState({
      annotations: [],
      passages: [
        row('a', 1, '1'),
        row('b', 2, '2'),
        row('b1', 3, '2.1'),
        row('c', 4, '3'),
      ],
    });
    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [sent(state.passages[1], '3')],
      moves: { b: { after: 'c' } },
    });

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/moves without b1/);
    expect(state.commits).toHaveLength(0);
    expect(order(state)).toEqual(['a:1', 'b:2', 'b1:2.1', 'c:3']);
  });

  it('moves a passage whose child the same save deletes', async () => {
    const state = createState({
      annotations: [],
      passages: [
        row('a', 1, '1'),
        row('b', 2, '2'),
        row('b1', 3, '2.1'),
        row('c', 4, '3'),
      ],
    });
    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [sent(state.passages[1], '3')],
      deletedUuids: ['b1'],
      moves: { b: { after: 'c' } },
    });

    expect(result.error).toBeUndefined();
    expect(result.success).toBe(true);
    expect(order(state)).toEqual(['a:1', 'c:2', 'b:3']);
  });

  it('reports an anchor deleted elsewhere as a conflict', async () => {
    const state = four();
    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [sent(state.passages[0], '3')],
      moves: { a: { after: 'gone' } },
    });

    expect(result.success).toBe(false);
    expect(result.conflict).toEqual({ passageUuids: ['gone'] });
    expect(state.commits).toHaveLength(0);
  });

  it('keeps one sort for the per-Toh variants of a moved endnote', async () => {
    const note = (
      uuid: string,
      sort: number,
      label: string,
      toh?: `toh${number}`,
    ): PassageRowDTO => ({
      ...row(uuid, sort, label, 'endnotes'),
      ...(toh ? { toh } : {}),
    });
    const state = createState({
      annotations: [],
      passages: [
        note('a', 1, 'n.1'),
        note('b1', 2, 'n.2', 'toh81'),
        note('b2', 2, 'n.2', 'toh82'),
        note('c', 3, 'n.3'),
      ],
    });
    const variant = (from: PassageRowDTO): Passage => ({
      ...sent(from, 'n.3'),
      toh: from.toh as Passage['toh'],
    });
    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [variant(state.passages[1]), variant(state.passages[2])],
      moves: { b1: { after: 'c' }, b2: { after: 'c' } },
    });

    expect(result.success).toBe(true);
    const sortOf = (uuid: string) =>
      state.passageUpserts.flat().find((r) => r.uuid === uuid)?.sort;
    expect(sortOf('b1')).toBe(sortOf('b2'));
    expect(order(state)).toEqual(['a:n.1', 'c:n.2', 'b1:n.3', 'b2:n.3']);
  });

  it('places new and moved passages on one anchor in the order listed', async () => {
    const state = four();
    const created: Passage = { ...sent(row('n', 9, '2')), content: 'new' };
    await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [created, sent(state.passages[3], '3')],
      anchors: { n: { after: 'a' } },
      moves: { d: { after: 'a' } },
    });

    expect(order(state)).toEqual(['a:1', 'n:2', 'd:3', 'b:4', 'c:5']);
  });

  it.each([
    ['into another tab', { a: { after: 'e' } }],
    ['anchored on a passage that is not stored', { a: { after: 'x' } }],
  ])('refuses a move %s before shifting anything', async (_name, moves) => {
    const state = four();
    state.passages.push(row('e', 9, '1', 'endnotes'));
    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [sent(state.passages[0])],
      moves,
    });

    expect(result.success).toBe(false);
    expect(state.ops).not.toContain('rpc:shift_passage_sorts');
    expect(state.commits).toHaveLength(0);
  });

  it('moves nothing when the commit fails after the shift', async () => {
    const state = four();
    state.failOn = { 'rpc:apply_passage_save': 'boom' };
    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [sent(state.passages[3], '1')],
      moves: { d: { before: 'a' } },
    });

    expect(result.success).toBe(false);
    expect(state.ops).toContain('rpc:shift_passage_sorts');
    expect(order(state)).toEqual(['a:1', 'b:2', 'c:3', 'd:4']);
  });
});

describe('savePassagesWithDeletions failure propagation', () => {
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const newPassage: Passage = {
    ...passage,
    uuid: 'passage-new',
    sort: 2,
    label: '2',
    annotations: [],
  };

  it('aborts before any content writes when shift_passage_sorts fails', async () => {
    const state = createState({
      passages: [],
      failOn: { 'rpc:shift_passage_sorts': 'shift failed' },
    });

    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [newPassage],
    });

    expect(result.success).toBe(false);
    expect(result.error).toContain('shift');
    expect(state.ops).not.toContain('upsert:passages');
    expect(state.ops).not.toContain('delete:passages');
  });

  it('saves nothing when the commit fails', async () => {
    const state = createState({
      annotations: [annotationRow],
      passages: [passageRow],
      failOn: { 'upsert:annotations': 'annotations failed' },
    });

    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [
        {
          ...passage,
          content: 'Changed text',
          annotations: [{ ...passage.annotations[0], end: 12 }],
        },
      ],
    });

    expect(result.success).toBe(false);
    expect(result.error).toContain('Nothing was saved');
    expect(result.outcomeUnknown).toBeUndefined();
    // The passage upsert ran in the same call and was rolled back.
    expect(state.ops).toContain('upsert:passages');
    expect(state.passages).toEqual([passageRow]);
    expect(state.annotations).toEqual([annotationRow]);
  });

  it('rolls renumbered labels back with the content', async () => {
    const state = createState({
      passages: [{ ...passageRow, uuid: 'neighbor', label: '2', sort: 3 }],
      failOn: { 'upsert:passages:labels': 'renumber failed' },
    });

    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [newPassage],
    });

    expect(result.success).toBe(false);
    expect(result.error).toContain('Nothing was saved');
    expect(state.passages.map((row) => [row.uuid, row.label])).toEqual([
      ['neighbor', '2'],
    ]);
  });

  // A retry still sees the passage as new, so it renumbers the series again.
  it('rolls back what an insert renumbers when its delete fails, and a retry converges', async () => {
    const state = createState({
      passages: [
        { ...passageRow, uuid: 'neighbor', label: '2', sort: 3 },
        { ...passageRow, uuid: 'gone', label: '3', sort: 4 },
      ],
      failOn: { 'delete:passages': 'delete failed' },
    });
    const save = () =>
      savePassagesWithDeletions({
        client: createFakeClient(state),
        passages: [newPassage],
        deletedUuids: ['gone'],
      });

    expect((await save()).success).toBe(false);
    expect(
      Object.fromEntries(state.passages.map((row) => [row.uuid, row.label])),
    ).toEqual({ neighbor: '2', gone: '3' });

    state.failOn = undefined;
    expect((await save()).success).toBe(true);
    expect(
      Object.fromEntries(
        state.passages.map((row) => [row.uuid, [row.label, row.sort]]),
      ),
    ).toEqual({ 'passage-new': ['2', 2], neighbor: ['3', 3] });
  });

  it('reports a commit whose response was lost as possibly applied', async () => {
    const state = createState({
      passages: [{ ...passageRow, uuid: 'neighbor', label: '2', sort: 3 }],
    });
    state.loseCommitResponse = true;

    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [newPassage],
    });

    expect(result.success).toBe(false);
    expect(result.outcomeUnknown).toBe(true);
    expect(result.error).toContain('may have been applied');
    expect(state.passages.map((row) => row.uuid)).toContain('passage-new');
  });

  it('plans labels per work when a save touches two', async () => {
    const state = createState({
      passages: [
        { ...passageRow, uuid: 'a2', label: '2', sort: 3 },
        { ...passageRow, uuid: 'b1', work_uuid: 'work-2', label: '1', sort: 1 },
        { ...passageRow, uuid: 'b2', work_uuid: 'work-2', label: '2', sort: 2 },
      ],
    });

    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [newPassage],
      deletedUuids: ['b1'],
    });

    expect(result.success).toBe(true);
    expect(
      Object.fromEntries(state.passages.map((row) => [row.uuid, row.label])),
    ).toMatchObject({ 'passage-new': '2', a2: '3', b2: '1' });
  });

  it('keeps the stored toh of a payload passage that leaves it out when grouping variants', async () => {
    const state = createState({
      passages: [
        {
          ...passageRow,
          uuid: 'v1',
          label: 'n.2',
          sort: 3,
          toh: 'toh1' as never,
        },
        {
          ...passageRow,
          uuid: 'v2',
          label: 'n.2',
          sort: 3,
          toh: 'toh2' as never,
        },
        { ...passageRow, uuid: 'c', label: 'n.3', sort: 4 },
      ],
    });

    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [
        { ...newPassage, label: 'n.2' },
        // Sent without its toh, as the GraphQL input does.
        {
          ...passage,
          uuid: 'v1',
          label: 'n.2',
          sort: 3,
          content: 'edited',
          annotations: [],
        },
      ],
    });

    expect(result.success).toBe(true);
    // Both variants still share one slot.
    expect(
      Object.fromEntries(state.passages.map((row) => [row.uuid, row.label])),
    ).toMatchObject({ v1: 'n.3', v2: 'n.3', c: 'n.4' });
  });

  it('aborts the deletion sequence while passages still exist when annotation cleanup fails', async () => {
    const state = createState({
      annotations: [annotationRow],
      passages: [passageRow],
      failOn: { 'delete:annotations:by-passage': 'cleanup failed' },
    });

    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [],
      deletedUuids: ['passage-1'],
    });

    expect(result.success).toBe(false);
    expect(state.ops).not.toContain('delete:passages');
    expect(state.deletedPassageUuids).toEqual([]);
  });

  it('commits a delete and the labels it renumbers in one call', async () => {
    const state = createState({
      annotations: [],
      passages: [
        passageRow,
        { ...passageRow, uuid: 'passage-2', label: '2', sort: 2 },
      ],
    });

    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [],
      deletedUuids: ['passage-1'],
    });

    expect(result.success).toBe(true);
    expect(result.renumberedPassages).toEqual([
      { uuid: 'passage-2', label: '1' },
    ]);
    expect(state.commits).toEqual([
      expect.objectContaining({
        p_labels: [{ uuid: 'passage-2', label: '1' }],
        p_delete_passages: ['passage-1'],
      }),
    ]);
  });

  it('writes what a delete renumbers on a payload passage with its content', async () => {
    const state = createState({
      annotations: [],
      passages: [
        { ...passageRow, uuid: 'gone', label: '2', sort: 2 },
        { ...passageRow, uuid: 'p3', label: '3', sort: 3 },
        { ...passageRow, uuid: 'p4', label: '4', sort: 4 },
      ],
    });

    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [
        { ...passage, uuid: 'p3', label: '3', sort: 3, annotations: [] },
      ],
      deletedUuids: ['gone'],
    });

    expect(result.success).toBe(true);
    expect(state.commits[0]).toMatchObject({
      p_passages: [expect.objectContaining({ uuid: 'p3', label: '2' })],
      p_labels: [{ uuid: 'p4', label: '3' }],
    });
    expect(result.passages.find((row) => row.uuid === 'p3')?.label).toBe('2');
  });

  it('preserves stored annotations for passages with an incomplete export', async () => {
    const state = createState({
      annotations: [
        annotationRow,
        { ...annotationRow, uuid: 'annotation-2', start: 5, end: 9 },
      ],
      passages: [passageRow],
    });

    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      // annotation-2 is absent from the payload, but the export is flagged
      // incomplete — the omission is a serialization gap, not a deletion.
      passages: [{ ...passage, annotationsIncomplete: true }],
    });

    expect(result.success).toBe(true);
    expect(state.deletedAnnotationUuids).toEqual([]);
  });

  it('still deletes omitted annotations of complete sibling passages', async () => {
    const completeSibling: Passage = {
      ...passage,
      uuid: 'passage-2',
      sort: 2,
      label: '2',
      annotations: [],
    };
    const siblingRow: PassageRowDTO = {
      ...passageRow,
      uuid: 'passage-2',
      sort: 2,
      label: '2',
    };

    const state = createState({
      annotations: [
        annotationRow,
        {
          ...annotationRow,
          uuid: 'annotation-sibling',
          passage_uuid: 'passage-2',
        },
      ],
      passages: [passageRow, siblingRow],
    });

    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [{ ...passage, annotationsIncomplete: true }, completeSibling],
    });

    expect(result.success).toBe(true);
    // The incomplete passage's annotation survives; the complete sibling's
    // omitted annotation is deleted as a real removal.
    expect(state.deletedAnnotationUuids).toEqual(['annotation-sibling']);
  });

  it('reports failure when the orphaned annotation delete fails', async () => {
    const state = createState({
      annotations: [
        annotationRow,
        { ...annotationRow, uuid: 'annotation-2', start: 5, end: 9 },
      ],
      passages: [passageRow],
      failOn: { 'delete:annotations': 'orphan delete failed' },
    });

    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [passage],
    });

    expect(result.success).toBe(false);
    expect(result.error).toContain('Nothing was saved');
    expect(state.annotations.map((row) => row.uuid)).toContain('annotation-2');
  });

  // DEV-720. The editor holds a window of a series, not all of it, so it can
  // only renumber the notes it has loaded. Those arrive already carrying their
  // expected label; treating that as "the rest of the series is contiguous"
  // stopped the walk at the edge of the window and left every note beyond it
  // sharing a number with its neighbour.
  describe('renumbering past the editor window', () => {
    /** n.843 inserted after n.842; the editor had n.843–n.844 loaded. */
    const insertedNote: Passage = {
      uuid: 'note-new',
      workUuid: 'work-1',
      content: '',
      label: 'n.843',
      sort: 843,
      type: 'endnotes',
      annotations: [],
    };

    /** The old n.843, renumbered by the client and sent in the payload. */
    const clientRenumbered: Passage = {
      ...insertedNote,
      uuid: 'note-843',
      content: 'Was n.843',
      label: 'n.844',
      sort: 844,
    };

    const endnoteRow = (
      uuid: string,
      label: string,
      sort: number,
    ): PassageRowDTO => ({
      uuid,
      work_uuid: 'work-1',
      content: label,
      label,
      sort,
      type: 'endnotes',
    });

    it('renumbers notes past the window and reports their new labels', async () => {
      const state = createState({
        passages: [
          // Already upserted with the label the client computed.
          endnoteRow('note-843', 'n.844', 844),
          // Never loaded by the editor, so still holding pre-insert labels.
          endnoteRow('note-844', 'n.844', 845),
          endnoteRow('note-845', 'n.845', 846),
        ],
      });

      const result = await savePassagesWithDeletions({
        client: createFakeClient(state),
        passages: [insertedNote, clientRenumbered],
      });

      expect(result.success).toBe(true);
      expect(state.labelUpserts.flat()).toEqual([
        { uuid: 'note-844', label: 'n.845' },
        { uuid: 'note-845', label: 'n.846' },
      ]);
      expect(result.renumberedPassages).toEqual([
        { uuid: 'note-844', label: 'n.845' },
        { uuid: 'note-845', label: 'n.846' },
      ]);
    });

    it('still stops at a note that was already contiguous on its own', async () => {
      const state = createState({
        passages: [
          // Not in the payload: its label is authoritative evidence that the
          // tail of the series needs no renumbering.
          endnoteRow('note-untouched', 'n.844', 844),
          endnoteRow('note-845', 'n.845', 845),
        ],
      });

      const result = await savePassagesWithDeletions({
        client: createFakeClient(state),
        passages: [insertedNote],
      });

      expect(result.success).toBe(true);
      expect(state.labelUpserts).toEqual([]);
      expect(result.renumberedPassages).toEqual([]);
    });

    // A work spanning several Tohoku texts holds per-text variants of one note:
    // same label, distinguished by a non-null `toh`. Advancing the number once
    // per row fans a single slot out across several numbers and cascades
    // through the rest of the sequence.
    it('moves every per-text variant of a slot to the same new number', async () => {
      const state = createState({
        passages: [
          { ...endnoteRow('n4-916', 'n.4', 844), toh: 'toh916' },
          { ...endnoteRow('n4-526', 'n.4', 845), toh: 'toh526' },
          { ...endnoteRow('n4-141', 'n.4', 846), toh: 'toh141' },
          endnoteRow('n5', 'n.5', 847),
        ],
      });

      const result = await savePassagesWithDeletions({
        client: createFakeClient(state),
        passages: [{ ...insertedNote, label: 'n.4' }],
      });

      expect(result.success).toBe(true);
      expect(state.labelUpserts.flat()).toEqual([
        { uuid: 'n4-916', label: 'n.5' },
        { uuid: 'n4-526', label: 'n.5' },
        { uuid: 'n4-141', label: 'n.5' },
        { uuid: 'n5', label: 'n.6' },
      ]);
    });

    // Per-text variants of one label routinely share a sort, so the label
    // index must page by a total order or it drops one that falls on a page
    // boundary.
    it('does not skip passages sharing the sort of the last paged row', async () => {
      const pageSize = 500;
      const passages: PassageRowDTO[] = [];

      // Notes each holding the label of the note before it, so every one of
      // them needs renumbering and the walk cannot exit early.
      for (let i = 0; i < pageSize; i++) {
        passages.push(endnoteRow(`bulk-${i}`, `n.${843 + i}`, 844 + i));
      }
      const lastPagedSort = 844 + pageSize - 1;
      const lastPagedLabel = `n.${843 + pageSize - 1}`;
      // The last of them and a per-text variant of it share a sort, across the
      // boundary of the second page.
      passages[pageSize - 1] = {
        ...passages[pageSize - 1],
        toh: 'toh526',
      };
      passages.push({
        ...endnoteRow('variant-sharing-sort', lastPagedLabel, lastPagedSort),
        toh: 'toh916',
      });

      const state = createState({ passages });

      const result = await savePassagesWithDeletions({
        client: createFakeClient(state),
        passages: [insertedNote],
      });

      expect(result.success).toBe(true);
      const renumbered = new Map(
        result.renumberedPassages.map((row) => [row.uuid, row.label]),
      );

      // It took more than one page to get there...
      expect(
        state.ops.filter((op) => op === 'select:passages:labels').length,
      ).toBeGreaterThan(1);
      // ...and the variant landed on the same number as the sibling it shares a
      // slot with, rather than being read past and left stale.
      const siblingLabel = renumbered.get(`bulk-${pageSize - 1}`);
      expect(siblingLabel).toBe(`n.${844 + pageSize - 1}`);
      expect(renumbered.get('variant-sharing-sort')).toBe(siblingLabel);
    });

    it('renames each child label once when an insert renumbers its parent', async () => {
      const state = createState({
        passages: [
          endnoteRow('a', 'n.843', 844),
          endnoteRow('a1', 'n.843.1', 845),
          endnoteRow('b', 'n.844', 846),
          endnoteRow('b1', 'n.844.1', 847),
        ],
      });

      const result = await savePassagesWithDeletions({
        client: createFakeClient(state),
        passages: [insertedNote],
      });

      expect(result.success).toBe(true);
      const labels = Object.fromEntries(
        state.passages.map((row) => [row.uuid, row.label]),
      );
      expect(labels).toMatchObject({
        'note-new': 'n.843',
        a: 'n.844',
        a1: 'n.844.1',
        b: 'n.845',
        b1: 'n.845.1',
      });
      expect(state.ops).not.toContain('rpc:rename_passage_label_prefix');
    });

    it("writes a payload passage's new label with its content", async () => {
      const state = createState({
        passages: [endnoteRow('note-843', 'n.843', 844)],
      });

      await savePassagesWithDeletions({
        client: createFakeClient(state),
        passages: [insertedNote, { ...clientRenumbered, label: 'n.843' }],
      });

      expect(
        state.passageUpserts.flat().find((row) => row.uuid === 'note-843'),
      ).toMatchObject({ label: 'n.844' });
      expect(state.labelUpserts).toEqual([]);
    });

    it('omits passages returned in `passages` from `renumberedPassages`', async () => {
      const state = createState({
        passages: [
          endnoteRow('note-843', 'n.844', 844),
          endnoteRow('note-844', 'n.844', 845),
        ],
      });

      const result = await savePassagesWithDeletions({
        client: createFakeClient(state),
        // note-844 is both in the payload and renumbered by the walk; it comes
        // back in `passages` with its final label, so reporting it twice would
        // be redundant.
        passages: [
          insertedNote,
          clientRenumbered,
          { ...clientRenumbered, uuid: 'note-844', label: 'n.845', sort: 845 },
        ],
      });

      expect(result.success).toBe(true);
      expect(result.renumberedPassages).toEqual([]);
      expect(result.passages.map((row) => row.uuid)).toContain('note-844');
    });
  });
});

describe('savePassagesWithDeletions hardening', () => {
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const writes = (state: FakeState) =>
    state.ops.filter(
      (op) =>
        op.startsWith('upsert:') ||
        op.startsWith('delete:') ||
        op.startsWith('rpc:'),
    );

  describe('failed reads write nothing', () => {
    it.each([
      ['select:passages'],
      ['select:annotations'],
      ['select:passages:deleted'],
    ])('%s', async (op) => {
      const state = createState({
        annotations: [annotationRow],
        passages: [passageRow, { ...passageRow, uuid: 'gone', sort: 2 }],
        failOn: { [op]: 'read failed' },
      });

      const result = await savePassagesWithDeletions({
        client: createFakeClient(state),
        passages: [
          { ...passage, content: 'Body text!' },
          { ...passage, uuid: 'new', annotations: [] },
        ],
        deletedUuids: ['gone'],
      });

      expect(result.success).toBe(false);
      expect(result.error).toContain('nothing was saved');
      expect(writes(state)).toEqual([]);
    });
  });

  it('deletes an omitted annotation stored past the first 1000 rows', async () => {
    const stored = Array.from({ length: 1200 }, (_, i) => ({
      ...annotationRow,
      uuid: `annotation-${String(i).padStart(4, '0')}`,
    }));
    const state = createState({ annotations: stored, passages: [passageRow] });

    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [
        {
          ...passage,
          annotations: stored.slice(0, 1199).map((row) => ({
            uuid: row.uuid,
            passageUuid: 'passage-1',
            start: 0,
            end: 9,
            type: 'paragraph' as const,
          })),
        },
      ],
    });

    expect(result.success).toBe(true);
    expect(state.deletedAnnotationUuids).toEqual(['annotation-1199']);
  });

  it('keeps every `in` list within one batch', async () => {
    const rows = Array.from({ length: 450 }, (_, i) => ({
      ...passageRow,
      uuid: `p-${i}`,
      sort: i,
    }));
    const state = createState({ passages: rows });

    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: rows.slice(0, 300).map((row) => ({
        ...passage,
        uuid: row.uuid,
        sort: row.sort,
        content: 'changed',
        annotations: [],
      })),
      deletedUuids: rows.slice(300).map((row) => row.uuid),
    });

    expect(result.success).toBe(true);
    expect(result.deletedCount).toBe(150);
    expect(result.passages).toHaveLength(300);
    expect(state.maxInLength).toBeLessThanOrEqual(200);
  });

  describe('rejects an invalid payload before any read', () => {
    const annotation = passage.annotations[0];
    it.each<[string, Parameters<typeof savePassagesWithDeletions>[0]]>([
      [
        'a passage sent twice',
        { client: null as never, passages: [passage, passage] },
      ],
      [
        'a passage both saved and deleted',
        {
          client: null as never,
          passages: [passage],
          deletedUuids: ['passage-1'],
        },
      ],
      [
        'an annotation sent twice',
        {
          client: null as never,
          passages: [{ ...passage, annotations: [annotation, annotation] }],
        },
      ],
      [
        'an annotation naming another passage',
        {
          client: null as never,
          passages: [
            {
              ...passage,
              annotations: [{ ...annotation, passageUuid: 'passage-2' }],
            },
          ],
        },
      ],
      [
        'raw rows for a passage outside the save',
        {
          client: null as never,
          passages: [{ ...passage, annotations: [] }],
          rawAnnotations: {
            'passage-2': [{ ...annotationRow, uuid: 'row-1' }],
          },
        },
      ],
      [
        'a passage sending both annotations and raw rows',
        {
          client: null as never,
          passages: [passage],
          rawAnnotations: {
            'passage-1': [{ ...annotationRow, uuid: 'row-1' }],
          },
        },
      ],
      [
        'a raw row naming another passage',
        {
          client: null as never,
          passages: [{ ...passage, annotations: [] }],
          rawAnnotations: {
            'passage-1': [{ ...annotationRow, passage_uuid: 'passage-2' }],
          },
        },
      ],
      [
        'a raw row whose second passage field names another passage',
        {
          client: null as never,
          passages: [{ ...passage, annotations: [] }],
          rawAnnotations: {
            'passage-1': [
              {
                ...annotationRow,
                passage_uuid: 'passage-1',
                passageUuid: 'passage-2',
              },
            ],
          },
        },
      ],
      [
        'raw rows marked incomplete',
        {
          client: null as never,
          passages: [
            { ...passage, annotations: [], annotationsIncomplete: true },
          ],
          rawAnnotations: { 'passage-1': [] },
        },
      ],
      [
        'a raw row sent twice',
        {
          client: null as never,
          passages: [{ ...passage, annotations: [] }],
          rawAnnotations: { 'passage-1': [annotationRow, annotationRow] },
        },
      ],
    ])('%s', async (_, args) => {
      const state = createState({ passages: [passageRow] });
      const result = await savePassagesWithDeletions({
        ...args,
        client: createFakeClient(state),
      });

      expect(result.success).toBe(false);
      expect(result.error).toMatch(/^Invalid save, nothing was saved/);
      expect(state.ops).toEqual([]);
    });
  });

  it('fills in an annotation passage the caller left out', async () => {
    const state = createState({ passages: [passageRow] });

    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [
        {
          ...passage,
          annotations: [{ ...passage.annotations[0], passageUuid: '' }],
        },
      ],
    });

    expect(result.success).toBe(true);
    expect(state.annotationUpserts.flat()[0].passage_uuid).toBe('passage-1');
  });

  it('reports a failed read-back as a warning, not a failure', async () => {
    const state = createState({
      passages: [passageRow],
      failOn: { 'select:passages:saved': 'read failed' },
    });

    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [{ ...passage, content: 'Body text!' }],
    });

    expect(result.success).toBe(true);
    expect(result.passages).toEqual([]);
    expect(result.warnings?.[0]).toContain('read failed');
  });

  // The deleted note was read before the shifts; renumbering from its old
  // sort would relabel the note before it.
  it('renumbers after a deleted note from where the shifts moved it', async () => {
    const note = (n: number): PassageRowDTO => ({
      uuid: `n${n}`,
      work_uuid: 'work-1',
      content: `note ${n}`,
      label: `n.${n}`,
      sort: 9 + n,
      type: 'endnotes',
    });
    const created = (uuid: string): Passage => ({
      uuid,
      workUuid: 'work-1',
      content: uuid,
      label: '',
      sort: 11,
      type: 'translation',
      annotations: [],
    });
    const state = createState({ passages: [1, 2, 3, 4, 5, 6].map(note) });

    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [created('x'), created('y')],
      deletedUuids: ['n4'],
      anchors: { x: { after: 'n1' }, y: { after: 'n1' } },
    });

    expect(result.success).toBe(true);
    const labels = new Map(state.passages.map((row) => [row.uuid, row.label]));
    expect(
      ['n1', 'n2', 'n3', 'n5', 'n6'].map((uuid) => labels.get(uuid)),
    ).toEqual(['n.1', 'n.2', 'n.3', 'n.4', 'n.5']);
  });

  // Inserting a labelled note relabels the one about to be deleted, too.
  it('renumbers after a deleted note from the label an insert gave it', async () => {
    const note = (n: number): PassageRowDTO => ({
      uuid: `n${n}`,
      work_uuid: 'work-1',
      content: `note ${n}`,
      label: `n.${n}`,
      sort: 9 + n,
      type: 'endnotes',
    });
    const state = createState({ passages: [1, 2, 3, 4, 5, 6].map(note) });

    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [
        {
          uuid: 'x',
          workUuid: 'work-1',
          content: 'x',
          label: 'n.2',
          sort: 11,
          type: 'endnotes',
          annotations: [],
        },
      ],
      deletedUuids: ['n4'],
      anchors: { x: { after: 'n1' } },
    });

    expect(result.success).toBe(true);
    const labels = new Map(state.passages.map((row) => [row.uuid, row.label]));
    expect(
      ['n1', 'x', 'n2', 'n3', 'n5', 'n6'].map((uuid) => labels.get(uuid)),
    ).toEqual(['n.1', 'n.2', 'n.3', 'n.4', 'n.5', 'n.6']);
  });

  it('never deletes a stored row of a type editors do not load', async () => {
    const state = createState({
      passages: [passageRow],
      annotations: [
        annotationRow,
        { ...annotationRow, uuid: 'legacy', type: 'deprecated-internal-link' },
      ],
    });

    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [passage],
    });

    expect(result.success).toBe(true);
    expect(state.deletedAnnotationUuids).toEqual([]);
  });

  describe('offsets', () => {
    it('rejects a written annotation past the end of its passage', async () => {
      const state = createState({ passages: [passageRow] });

      const result = await savePassagesWithDeletions({
        client: createFakeClient(state),
        passages: [
          {
            ...passage,
            annotations: [{ ...passage.annotations[0], end: 10 }],
          },
        ],
      });

      expect(result.success).toBe(false);
      expect(result.error).toContain('annotation-1');
      expect(writes(state)).toEqual([]);
    });

    it('measures content in UTF-16 units', async () => {
      // One astral character is two UTF-16 units.
      const content = 'a\u{1F600}b';
      const state = createState({
        passages: [{ ...passageRow, content: 'old' }],
      });
      const save = (end: number) =>
        savePassagesWithDeletions({
          client: createFakeClient(state),
          passages: [
            {
              ...passage,
              content,
              annotations: [{ ...passage.annotations[0], end }],
            },
          ],
        });

      expect((await save(4)).success).toBe(true);
      expect((await save(5)).success).toBe(false);
    });

    it('rejects a reversed range', async () => {
      const state = createState({ passages: [passageRow] });

      const result = await savePassagesWithDeletions({
        client: createFakeClient(state),
        passages: [
          {
            ...passage,
            annotations: [{ ...passage.annotations[0], start: 5, end: 2 }],
          },
        ],
      });

      expect(result.success).toBe(false);
    });

    it('does not check a stored row the save leaves alone', async () => {
      const state = createState({
        passages: [passageRow],
        annotations: [
          annotationRow,
          { ...annotationRow, uuid: 'overrun', start: 0, end: 40 },
        ],
      });

      const result = await savePassagesWithDeletions({
        client: createFakeClient(state),
        passages: [
          {
            ...passage,
            content: 'Body text!',
            annotationsIncomplete: true,
          },
        ],
      });

      expect(result.success).toBe(true);
      expect(state.deletedAnnotationUuids).toEqual([]);
    });
  });

  it('fails when a delete is silently filtered', async () => {
    const state = createState({
      passages: [passageRow],
      annotations: [annotationRow, { ...annotationRow, uuid: 'annotation-2' }],
      protectedUuids: ['annotation-2'],
    });

    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [passage],
    });

    expect(result.success).toBe(false);
    expect(result.error).toContain('Nothing was saved');
    expect(state.annotations).toHaveLength(2);
  });

  // The commit cannot tell a row already gone from one it may not delete;
  // a retry reads the row as gone and succeeds.
  it('fails a delete of a row another save already removed, and a retry succeeds', async () => {
    const state = createState({
      passages: [passageRow],
      annotations: [annotationRow, { ...annotationRow, uuid: 'annotation-2' }],
    });
    state.vanishOnDelete.add('annotation-2');
    const save = () =>
      savePassagesWithDeletions({
        client: createFakeClient(state),
        passages: [passage],
      });

    expect((await save()).success).toBe(false);
    expect((await save()).success).toBe(true);
  });

  it('fails a passage delete whose annotations were not all removed', async () => {
    const state = createState({
      passages: [passageRow],
      annotations: [annotationRow],
      protectedUuids: ['annotation-1'],
    });

    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [],
      deletedUuids: ['passage-1'],
    });

    expect(result.success).toBe(false);
    expect(state.passages.map((row) => row.uuid)).toEqual(['passage-1']);
  });

  it('rejects an unchanged annotation that shortened content no longer fits', async () => {
    const state = createState({
      passages: [passageRow],
      annotations: [annotationRow],
    });

    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [{ ...passage, content: 'Body' }],
    });

    expect(result.success).toBe(false);
    expect(result.error).toContain('annotation-1');
    expect(state.passageUpserts).toEqual([]);
  });

  it('fails when a passage delete is silently filtered', async () => {
    const state = createState({
      passages: [passageRow],
      protectedUuids: ['passage-1'],
    });

    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [],
      deletedUuids: ['passage-1'],
    });

    expect(result.success).toBe(false);
    expect(result.error).toContain('Nothing was saved');
    expect(state.passages).toEqual([passageRow]);
  });

  it('keeps the stored columns a row in a mixed batch leaves out', async () => {
    const state = createState({
      passages: [
        { ...passageRow, xmlId: 'x-1', toh: 'toh1' as never },
        { ...passageRow, uuid: 'passage-2', sort: 2 },
      ],
    });

    await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [
        { ...passage, content: 'changed', annotations: [] },
        {
          ...passage,
          uuid: 'passage-2',
          sort: 2,
          content: 'changed',
          xmlId: 'x-2',
          annotations: [],
        },
      ],
    });

    const rows = new Map(
      state.passageUpserts.flat().map((row) => [row.uuid, row]),
    );
    expect(rows.get('passage-1')).toMatchObject({
      xmlId: 'x-1',
      toh: 'toh1',
      parent: null,
    });
    expect(rows.get('passage-2')).toMatchObject({ xmlId: 'x-2', toh: null });
  });

  it('keeps the stored toh of an annotation that leaves it out', async () => {
    const state = createState({
      passages: [passageRow],
      annotations: [{ ...annotationRow, toh: 'toh1' }],
    });

    await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [
        { ...passage, annotations: [{ ...passage.annotations[0], end: 4 }] },
      ],
    });

    expect(state.annotationUpserts.flat()[0]).toMatchObject({
      end: 4,
      toh: 'toh1',
    });
  });

  it('keeps the stored row of an annotation sent but not serializable', async () => {
    const state = createState({
      passages: [passageRow],
      annotations: [
        annotationRow,
        { ...annotationRow, uuid: 'odd', type: 'unknown' },
      ],
    });

    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [
        {
          ...passage,
          annotations: [
            ...passage.annotations,
            {
              uuid: 'odd',
              passageUuid: 'passage-1',
              start: 0,
              end: 1,
              type: 'no-such-type' as never,
            },
          ],
        },
      ],
    });

    expect(result.success).toBe(true);
    expect(state.deletedAnnotationUuids).toEqual([]);
  });

  it('deletes a link citing two deleted notes once', async () => {
    const link: AnnotationDTO = {
      uuid: 'ref-1',
      passage_uuid: 'passage-1',
      start: 4,
      end: 4,
      type: 'end-note-link',
      content: [{ uuid: 'note-1' }, { uuid: 'note-2' }],
    };
    const note = (uuid: string, sort: number): PassageRowDTO => ({
      ...passageRow,
      uuid,
      sort,
      label: '',
      type: 'endnotes',
    });
    const state = createState({
      passages: [passageRow, note('note-1', 5), note('note-2', 6)],
      annotations: [link],
    });

    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [],
      deletedUuids: ['note-1', 'note-2'],
    });

    expect(result.success).toBe(true);
    expect(state.deletedAnnotationUuids).toEqual(['ref-1']);
  });

  it('removes a link the editor dropped while deleting its note', async () => {
    const link: AnnotationDTO = {
      uuid: 'ref-1',
      passage_uuid: 'passage-1',
      start: 4,
      end: 4,
      type: 'end-note-link',
      content: [{ uuid: 'note-1' }],
    };
    const state = createState({
      passages: [
        passageRow,
        { ...passageRow, uuid: 'note-1', sort: 5, label: '', type: 'endnotes' },
      ],
      annotations: [annotationRow, link],
    });

    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [passage],
      deletedUuids: ['note-1'],
    });

    expect(result.success).toBe(true);
    expect(state.deletedAnnotationUuids).toEqual(['ref-1']);
  });
});

describe('savePassagesWithDeletions ignored rows and kept rows', () => {
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const quoteRow: AnnotationDTO = {
    uuid: 'quote-1',
    passage_uuid: 'passage-1',
    start: 5,
    end: 9,
    type: 'quote',
    content: [],
  };
  const edited = (content: string, extra: Partial<Passage> = {}): Passage => ({
    ...passage,
    content,
    annotations: [],
    ...extra,
  });

  it('moves an ignored row with the text and never deletes it', async () => {
    const state = createState({
      annotations: [quoteRow],
      passages: [passageRow],
    });

    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [edited('My body text')],
    });

    expect(result.success).toBe(true);
    expect(state.annotations).toEqual([
      expect.objectContaining({ uuid: 'quote-1', start: 8, end: 12 }),
    ]);
    expect(state.deletedAnnotationUuids).toEqual([]);
  });

  it('leaves an ignored row it cannot place, and says so', async () => {
    const state = createState({
      annotations: [{ ...quoteRow, start: 2, end: 3 }],
      passages: [{ ...passageRow, content: 'aaa' }],
    });

    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [edited('aa')],
    });

    expect(result.success).toBe(true);
    expect(state.annotations).toEqual([
      expect.objectContaining({ uuid: 'quote-1', start: 2, end: 3 }),
    ]);
    expect(result.warnings).toEqual([
      expect.stringContaining('Annotation quote-1'),
    ]);
  });

  it('does not move the rows of a passage with an incomplete export', async () => {
    const state = createState({
      annotations: [quoteRow],
      passages: [passageRow],
    });

    await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [edited('My body text', { annotationsIncomplete: true })],
    });

    expect(state.annotationUpserts).toEqual([]);
  });

  it('leaves kept rows as stored and deletes the other absent ones', async () => {
    const state = createState({
      annotations: [
        annotationRow,
        { ...annotationRow, uuid: 'overrun', end: 50 },
        { ...annotationRow, uuid: 'cut', start: 5 },
      ],
      passages: [passageRow],
    });

    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [passage],
      keepAnnotationUuids: ['overrun'],
    });

    expect(result.success).toBe(true);
    expect(state.deletedAnnotationUuids).toEqual(['cut']);
    expect(state.annotations.map((row) => row.uuid)).toContain('overrun');
  });

  it('rejects an annotation both sent and kept', async () => {
    const state = createState({ annotations: [annotationRow] });

    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [passage],
      keepAnnotationUuids: ['annotation-1'],
    });

    expect(result.success).toBe(false);
    expect(result.error).toContain('both sent and kept');
    expect(state.ops).toEqual([]);
  });
});

describe('replace on the shared save', () => {
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const replaceIn = async (
    state: FakeState,
    searchText: string,
    replaceText = '',
  ) => {
    const client = createFakeClient(state);
    const rows = await fetchReplaceRows({ client, targetUuids: ['passage-1'] });
    if (!rows.ok) throw new Error(rows.error);
    const read = await fetchReplaceAnnotations({
      client,
      rows: rows.orderedRows,
    });
    if (!read.ok) throw new Error(read.error);
    const [row] = rows.orderedRows;
    const replaced = replacePassageText({
      passage: {
        ...passage,
        content: row.content,
        annotations: annotationsFromDTO(
          read.annotationsByPassageUuid.get(row.uuid),
          row.content.length,
        ) as Annotation[],
      },
      searchText,
      replaceText,
    });
    return {
      read,
      result: await savePassagesWithDeletions({
        client,
        passages: [replaced.passage],
        keepAnnotationUuids: read.keepAnnotationUuids,
      }),
    };
  };

  it('keeps a stored row that does not fit, and deletes one whose text it cut', async () => {
    const state = createState({
      annotations: [
        annotationRow,
        { ...annotationRow, uuid: 'reversed', start: 5, end: 2 },
        { ...annotationRow, uuid: 'cut', start: 5 },
      ],
      passages: [passageRow],
    });

    const { read, result } = await replaceIn(state, 'text');

    expect(read.keepAnnotationUuids).toEqual(['reversed']);
    expect(result.success).toBe(true);
    expect(state.deletedAnnotationUuids).toEqual(['cut']);
    expect(state.annotations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ uuid: 'annotation-1', start: 0, end: 5 }),
        expect.objectContaining({ uuid: 'reversed', start: 5, end: 2 }),
      ]),
    );
  });

  it('keeps overrun and unknown-type rows that do not fit', async () => {
    const state = createState({
      annotations: [
        annotationRow,
        { ...annotationRow, uuid: 'overrun', end: 50 },
        { ...annotationRow, uuid: 'odd', type: 'mystery' as never, end: 40 },
      ],
      passages: [passageRow],
    });

    const { read, result } = await replaceIn(state, 'text');

    expect(read.keepAnnotationUuids.sort()).toEqual(['odd', 'overrun']);
    expect(result.success).toBe(true);
    expect(state.deletedAnnotationUuids).toEqual([]);
  });

  it('keeps a comment anchor and moves an ignored row with the text', async () => {
    const state = createState({
      annotations: [
        {
          ...annotationRow,
          uuid: 'comment',
          type: 'comment',
          start: 5,
          end: 9,
        },
        { ...annotationRow, uuid: 'quote', type: 'quote', start: 5, end: 9 },
      ],
      passages: [passageRow],
    });

    const { result } = await replaceIn(state, 'Body ');

    expect(result.success).toBe(true);
    expect(state.deletedAnnotationUuids).toEqual([]);
    ['comment', 'quote'].forEach((uuid) =>
      expect(state.annotations.find((row) => row.uuid === uuid)).toMatchObject({
        start: 0,
        end: 4,
      }),
    );
  });

  it('leaves an ignored row between two replaced occurrences as stored', async () => {
    const state = createState({
      annotations: [
        { ...annotationRow, uuid: 'quote', type: 'quote', start: 4, end: 5 },
      ],
      passages: [{ ...passageRow, content: 'foo X foo' }],
    });

    const { result } = await replaceIn(state, 'foo', 'bar');

    expect(result.success).toBe(true);
    expect(result.warnings).toEqual([expect.stringContaining('quote')]);
    expect(state.annotations.find((row) => row.uuid === 'quote')).toMatchObject(
      { start: 4, end: 5 },
    );
  });

  it('reads every annotation of a passage, past one page', async () => {
    const many = Array.from({ length: 1001 }, (_, at) => ({
      ...annotationRow,
      uuid: `a-${String(at).padStart(4, '0')}`,
    }));
    const state = createState({ annotations: many, passages: [passageRow] });

    const { read, result } = await replaceIn(state, 'text');

    expect(read.annotationsByPassageUuid.get('passage-1')).toHaveLength(1001);
    expect(result.success).toBe(true);
    expect(state.deletedAnnotationUuids).toEqual([]);
  });

  it('reads replace targets in batches', async () => {
    const state = createState({
      passages: Array.from({ length: 450 }, (_, at) => ({
        ...passageRow,
        uuid: `p-${at}`,
      })),
    });

    const rows = await fetchReplaceRows({
      client: createFakeClient(state),
      targetUuids: state.passages.map((row) => row.uuid),
    });

    expect(rows.ok && rows.orderedRows).toHaveLength(450);
    expect(state.maxInLength).toBeLessThanOrEqual(200);
  });
});

describe('savePassagesWithDeletions large saves', () => {
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const imported = (count: number): Passage[] =>
    Array.from({ length: count }, (_, at) => ({
      ...passage,
      uuid: `imported-${at}`,
      label: '',
      sort: at + 1,
      annotations: [],
    }));

  it('commits an import in chunks', async () => {
    const state = createState({});

    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: imported(501),
      chunked: true,
    });

    expect(result.success).toBe(true);
    expect(state.commits.map((call) => call.p_passages.length)).toEqual([
      500, 1,
    ]);
    expect(state.passages).toHaveLength(501);
  });

  it('commits a large save in one call unless it asks for chunks', async () => {
    const state = createState({});

    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: imported(501),
    });

    expect(result.success).toBe(true);
    expect(state.commits.map((call) => call.p_passages.length)).toEqual([501]);
  });

  it('keeps the chunks written before a failure, and says so', async () => {
    const state = createState({});
    let calls = 0;
    const client = createFakeClient(state) as unknown as {
      rpc: (name: string, args: unknown) => Promise<unknown>;
    };
    const rpc = client.rpc;
    client.rpc = (name, args) => {
      if (name === 'apply_passage_save' && ++calls === 2) {
        return Promise.resolve({
          error: { message: 'canceling statement', code: '57014' },
        });
      }
      return rpc(name, args);
    };

    const result = await savePassagesWithDeletions({
      client: client as never,
      passages: imported(501),
      chunked: true,
    });

    expect(result).toMatchObject({ success: false, savedCount: 500 });
    expect(result.error).toContain('Partly saved');
    expect(state.passages).toHaveLength(500);

    calls = 2;
    const retry = await savePassagesWithDeletions({
      client: client as never,
      passages: imported(501),
      chunked: true,
    });
    expect(retry.success).toBe(true);
    expect(state.passages.map((row) => row.sort)).toEqual(
      imported(501).map((p) => p.sort),
    );
  });
});

describe('re-running a chunked import', () => {
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  // Enough passages for two chunks, each with annotations sent without
  // uuids: two that differ only by content, and an exact duplicate.
  const emphasis = {
    kind: 'span',
    start: 0,
    end: 7,
    data: { textStyle: 'emphasis' },
  };
  const operations = Array.from({ length: 501 }, (_, at) => ({
    kind: 'upsert_passage' as const,
    passage: { label: '', type: 'translation', content: `Passage ${at}.` },
    annotations: [
      { kind: 'paragraph', start: 0, end: 8 + String(at).length },
      emphasis,
      emphasis,
      { kind: 'link', start: 0, end: 7, data: { href: 'https://a.example' } },
      { kind: 'link', start: 0, end: 7, data: { href: 'https://b.example' } },
    ],
  }));

  const runImport = (client: unknown, ops = operations) => {
    const normalized = normalizeImportOperations('work-1', ops);
    return upsertPassagesFromPreview({
      client: client as never,
      preview: {
        operations: normalized,
        counts: {
          titles: 0,
          passages: normalized.length,
          annotations: 0,
          workUpdates: 0,
          folioUpdates: 0,
        },
      },
    });
  };

  /** A client whose `n`-th commits fail as a statement timeout would. */
  const failingCommit = (state: FakeState, ...n: number[]) => {
    let calls = 0;
    const client = createFakeClient(state) as unknown as {
      rpc: (name: string, args: unknown) => Promise<unknown>;
    };
    const rpc = client.rpc;
    client.rpc = (name, args) => {
      if (name === 'apply_passage_save' && n.includes(++calls)) {
        return Promise.resolve({
          error: { message: 'canceling statement', code: '57014' },
        });
      }
      return rpc(name, args);
    };
    return client;
  };

  const rows = (state: FakeState) => ({
    passages: [...state.passages].sort((a, b) => a.uuid.localeCompare(b.uuid)),
    annotations: [...state.annotations].sort((a, b) =>
      a.uuid.localeCompare(b.uuid),
    ),
  });

  it('ends with the same rows as one clean run', async () => {
    const clean = createState({});
    await runImport(createFakeClient(clean));

    const state = createState({});
    let calls = 0;
    const client = createFakeClient(state) as unknown as {
      rpc: (name: string, args: unknown) => Promise<unknown>;
    };
    const rpc = client.rpc;
    client.rpc = (name, args) => {
      if (name === 'apply_passage_save' && ++calls === 2) {
        return Promise.resolve({
          error: { message: 'canceling statement', code: '57014' },
        });
      }
      return rpc(name, args);
    };

    await expect(runImport(client)).rejects.toThrow('Partly saved');
    expect(state.passages).toHaveLength(500);

    await runImport(client);

    expect(state.passages).toHaveLength(501);
    expect(state.annotations).toHaveLength(501 * 5);
    expect(rows(state)).toEqual(rows(clean));
    expect(
      [...state.passages, ...state.annotations].every(
        (row) => uuidVersion(row.uuid) === 5,
      ),
    ).toBe(true);
  });

  it('does not call its own placement of a tied passage a move', async () => {
    // The last passage shares the sort before it, so the retry places it by
    // shifting the passage the first run already saved.
    const tied = operations.map((operation, at) =>
      at === 500
        ? { ...operation, passage: { ...operation.passage, sort: 499 } }
        : operation,
    );
    const state = createState({});
    const client = failingCommit(state, 2);

    await expect(runImport(client, tied)).rejects.toThrow('Partly saved');
    await runImport(client, tied);
    expect(state.passages).toHaveLength(501);

    const passages = normalizeImportOperations('work-1', tied).flatMap(
      (operation) =>
        operation.kind === 'upsert_passage'
          ? [{ ...operation.passage, xmlId: operation.passage.xmlId ?? '' }]
          : [],
    );
    await expect(
      findMovedImportPassages({ client: client as never, passages }),
    ).resolves.toEqual([]);
  });

  it('is refused after a retry fails between its shift and its commit (known limit)', async () => {
    // Pinned so a change is deliberate: the docs list this as a known limit.
    // The failed retry's shift stays, so the tied passage the first run saved
    // ends above the one after it, which reads as a move. It fails safe.
    const tied = [
      ...operations,
      {
        ...operations[0],
        passage: { ...operations[0].passage, content: 'Passage 501.' },
        annotations: [{ kind: 'paragraph', start: 0, end: 11 }],
      },
    ].map((operation, at) =>
      at === 500
        ? { ...operation, passage: { ...operation.passage, sort: 499 } }
        : at === 501
          ? { ...operation, passage: { ...operation.passage, sort: 500 } }
          : operation,
    );
    const state = createState({});
    const client = failingCommit(state, 2, 3);

    await expect(runImport(client, tied)).rejects.toThrow('Partly saved');
    // The retry's first chunk is unchanged, so only its shift and failed
    // commit happen.
    await expect(runImport(client, tied)).rejects.toThrow('Nothing was saved');
    await runImport(client, tied);
    expect(state.passages).toHaveLength(502);

    const passages = normalizeImportOperations('work-1', tied).flatMap(
      (operation) =>
        operation.kind === 'upsert_passage'
          ? [{ ...operation.passage, xmlId: operation.passage.xmlId ?? '' }]
          : [],
    );
    await expect(
      findMovedImportPassages({ client: client as never, passages }),
    ).resolves.not.toEqual([]);
  });

  it('leaves an annotation an edit moved to another passage there', async () => {
    const one = operations.slice(0, 1);
    const state = createState({});
    await runImport(createFakeClient(state), one);
    const [moved] = state.annotations;
    state.passages.push({ ...passageRow, uuid: 'other', work_uuid: 'work-1' });
    state.annotations = state.annotations.map((row) =>
      row.uuid === moved.uuid ? { ...row, passage_uuid: 'other' } : row,
    );

    await runImport(createFakeClient(state), one);

    expect(
      state.annotations.find((row) => row.uuid === moved.uuid),
    ).toMatchObject({ passage_uuid: 'other' });
    expect(
      state.annotations.filter((row) => row.passage_uuid !== 'other'),
    ).toHaveLength(5);
  });

  it('replaces a moved annotation when the passage it was moved to is re-imported', async () => {
    const two = operations.slice(0, 2);
    const clean = createState({});
    await runImport(createFakeClient(clean), two);
    const state = createState({});
    await runImport(createFakeClient(state), two);
    const [first, second] = [...state.passages].sort((a, b) => a.sort - b.sort);
    const moved = state.annotations.find(
      (row) => row.passage_uuid === first.uuid,
    ) as AnnotationDTO;
    state.annotations = state.annotations.map((row) =>
      row.uuid === moved.uuid ? { ...row, passage_uuid: second.uuid } : row,
    );

    await runImport(createFakeClient(state), two);

    // Each passage ends with the import's annotations; the moved row, not
    // among the second passage's, is replaced by a copy on the first.
    const onPassage = (rows: AnnotationDTO[], uuid: string) =>
      rows.filter((row) => row.passage_uuid === uuid).length;
    expect(onPassage(state.annotations, first.uuid)).toBe(5);
    expect(onPassage(state.annotations, second.uuid)).toBe(5);
    expect(state.annotations.some((row) => row.uuid === moved.uuid)).toBe(
      false,
    );
    expect(state.annotations).toHaveLength(clean.annotations.length);
  });
});

describe('savePassagesWithDeletions raw annotation state', () => {
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('writes raw rows as given and deletes the stored rows they leave out, of every type', async () => {
    const quote: AnnotationDTO = {
      ...annotationRow,
      uuid: 'quote-1',
      type: 'quote',
      start: 5,
      end: 9,
    };
    const state = createState({
      annotations: [annotationRow, quote],
      passages: [passageRow],
    });

    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [{ ...passage, content: 'Body', annotations: [] }],
      rawAnnotations: { 'passage-1': [{ ...annotationRow, end: 4 }] },
    });

    expect(result.success).toBe(true);
    expect(state.deletedAnnotationUuids).toEqual(['quote-1']);
    expect(state.annotations).toEqual([
      expect.objectContaining({ uuid: 'annotation-1', start: 0, end: 4 }),
    ]);
    expect(result.warnings).toBeUndefined();
  });

  it('deletes a kept row on a raw passage when its list leaves it out', async () => {
    const state = createState({
      annotations: [annotationRow],
      passages: [passageRow],
    });

    const result = await savePassagesWithDeletions({
      client: createFakeClient(state),
      passages: [{ ...passage, annotations: [] }],
      rawAnnotations: { 'passage-1': [] },
      keepAnnotationUuids: ['annotation-1'],
    });

    expect(result.success).toBe(true);
    expect(state.deletedAnnotationUuids).toEqual(['annotation-1']);
  });
});
