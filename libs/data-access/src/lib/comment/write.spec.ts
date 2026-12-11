import {
  createComment,
  deleteComment,
  replyToComment,
  resolveComment,
  setCommentTags,
  updateComment,
} from './write';
import type { CommentDTO, DataClient } from '../types';

const AUTHOR = 'user-1';
const OTHER = 'user-2';
const PASSAGE = 'passage-1';

type FakeState = {
  comments: CommentDTO[];
  passages: { uuid: string }[];
  /** One entry per statement, as `<action>:<table>`. */
  ops: string[];
  /** An RLS-filtered UPDATE or DELETE: succeeds, affects nothing, no error. */
  refuseWrites: boolean;
  beforeUpdate?: () => void;
  error?: { message: string };
};

type Row = Record<string, unknown>;

class FakeQueryBuilder {
  private action?: 'select' | 'insert' | 'update' | 'delete';
  private payload: Row = {};
  private eqFilters: [string, string][] = [];
  private nullFilters: string[] = [];
  private inFilter?: [string, string[]];

  constructor(
    private readonly state: FakeState,
    private readonly table: string,
  ) {}

  select() {
    this.action ??= 'select';
    return this;
  }

  insert(row: Row) {
    this.action = 'insert';
    this.payload = row;
    return this;
  }

  update(patch: Row) {
    this.action = 'update';
    this.payload = patch;
    return this;
  }

  delete() {
    this.action = 'delete';
    return this;
  }

  eq(column: string, value: string) {
    this.eqFilters.push([column, value]);
    return this;
  }

  is(column: string, value: null) {
    if (value === null) this.nullFilters.push(column);
    return this;
  }

  in(column: string, values: string[]) {
    this.inFilter = [column, values];
    return this;
  }

  order() {
    return this;
  }

  range() {
    return this;
  }

  private rows(): Row[] {
    return this.table === 'comments'
      ? (this.state.comments as unknown as Row[])
      : (this.state.passages as unknown as Row[]);
  }

  private matching(): Row[] {
    return this.rows().filter((row) => {
      const eqMatches = this.eqFilters.every(
        ([column, value]) => row[column] === value,
      );
      const inMatches = this.inFilter
        ? this.inFilter[1].includes(String(row[this.inFilter[0]]))
        : true;
      return (
        eqMatches &&
        inMatches &&
        this.nullFilters.every((column) => row[column] == null)
      );
    });
  }

  private run(): { data: Row[] | null; error: { message: string } | null } {
    this.state.ops.push(`${this.action}:${this.table}`);

    if (this.state.error) return { data: null, error: this.state.error };

    switch (this.action) {
      case 'insert': {
        const inserted = {
          uuid: `comment-${this.state.comments.length + 1}`,
          parent_uuid: null,
          resolved_at: null,
          resolved_by: null,
          created_at: '2026-09-16T00:00:00Z',
          updated_at: '2026-09-16T00:00:00Z',
          ...this.payload,
        } as unknown as CommentDTO;
        this.state.comments.push(inserted);
        return { data: [inserted as unknown as Row], error: null };
      }
      case 'update': {
        this.state.beforeUpdate?.();
        if (this.state.refuseWrites) return { data: [], error: null };
        const affected = this.matching();
        for (const row of affected) Object.assign(row, this.payload);
        return { data: affected, error: null };
      }
      case 'delete': {
        if (this.state.refuseWrites) return { data: [], error: null };
        const affected = this.matching();
        const removed = new Set(affected.map((row) => String(row['uuid'])));
        // The `parent_uuid` cascade, which runs in the database rather than
        // through any statement this fake sees.
        let grew = true;
        while (grew) {
          grew = false;
          for (const row of this.state.comments) {
            const parent = row.parent_uuid;
            if (parent && removed.has(parent) && !removed.has(row.uuid)) {
              removed.add(row.uuid);
              grew = true;
            }
          }
        }
        this.state.comments = this.state.comments.filter(
          (row) => !removed.has(row.uuid),
        );
        return { data: affected, error: null };
      }
      default:
        return { data: this.matching(), error: null };
    }
  }

  single() {
    const { data, error } = this.run();
    return Promise.resolve({ data: data?.[0] ?? null, error });
  }

  maybeSingle() {
    return this.single();
  }

  then<TResult1 = unknown, TResult2 = never>(
    onfulfilled?:
      | ((value: {
          data: Row[] | null;
          error: { message: string } | null;
        }) => TResult1 | PromiseLike<TResult1>)
      | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ) {
    return Promise.resolve(this.run()).then(onfulfilled, onrejected);
  }
}

const comment = (overrides: Partial<CommentDTO> = {}): CommentDTO => ({
  uuid: 'root-1',
  entity_uuid: PASSAGE,
  entity_type: 'passage',
  content: 'A note',
  user_uuid: AUTHOR,
  created_at: '2026-09-15T00:00:00Z',
  updated_at: '2026-09-15T00:00:00Z',
  parent_uuid: null,
  resolved_at: null,
  resolved_by: null,
  tags: [],
  ...overrides,
});

const fakeClient = (overrides: Partial<FakeState> = {}) => {
  const state: FakeState = {
    comments: [],
    passages: [{ uuid: PASSAGE }],
    ops: [],
    refuseWrites: false,
    ...overrides,
  };

  const client = {
    from: (table: string) => new FakeQueryBuilder(state, table),
  } as unknown as DataClient;

  return { client, state };
};

describe('createComment', () => {
  it('saves the comment under the session user and returns it', async () => {
    const { client, state } = fakeClient();

    const result = await createComment({
      client,
      entityUuid: PASSAGE,
      entityType: 'passage',
      content: '  Needs a source  ',
      userUuid: AUTHOR,
    });

    expect(result.success).toBe(true);
    expect(result.comment).toMatchObject({
      entityUuid: PASSAGE,
      entityType: 'passage',
      content: 'Needs a source',
      userUuid: AUTHOR,
      replyCount: 0,
    });
    expect(state.comments).toHaveLength(1);
  });

  it('stores the body as an HTML fragment, keeping the markup a comment allows', async () => {
    const { client, state } = fakeClient();

    await createComment({
      client,
      entityUuid: PASSAGE,
      entityType: 'passage',
      content: '<p>First</p><p>Second<br />line</p>',
      userUuid: AUTHOR,
    });

    expect(state.comments[0].content).toBe(
      '<p>First</p><p>Second<br />line</p>',
    );
  });

  it('sanitizes the body on the way in, so no reader has to', async () => {
    // The narrowest point every writer passes through, GraphQL and MCP alike.
    const { client, state } = fakeClient();

    await createComment({
      client,
      entityUuid: PASSAGE,
      entityType: 'passage',
      content: '<p onclick="steal()">Note</p><script>steal()</script>',
      userUuid: AUTHOR,
    });

    expect(state.comments[0].content).toBe('<p>Note</p>');
  });

  it('rejects a body that is nothing but markup it refuses', async () => {
    // It sanitizes away to nothing, and nothing is empty — better than storing
    // a blank comment nobody wrote.
    const { client, state } = fakeClient();

    const result = await createComment({
      client,
      entityUuid: PASSAGE,
      entityType: 'passage',
      content: '<script>steal()</script>',
      userUuid: AUTHOR,
    });

    expect(result).toEqual({
      success: false,
      error: 'Comment cannot be empty',
    });
    expect(state.comments).toEqual([]);
  });

  it('stores a body whose only content is a labelled mention and rejects an unlabelled one', async () => {
    const { client, state } = fakeClient();
    const labelledItems = JSON.stringify([
      {
        uuid: '0b0e6a6e-6a4b-4f0b-9a52-3f5f2b6c1d01',
        entity: '5c1f0d2e-8a3b-4c7d-9e6f-1a2b3c4d5e6f',
        linkType: 'work',
        displayText: 'toh3887',
      },
    ]).replace(/"/g, '&quot;');
    const link =
      '<a class="mention-link" type="mention" uuid="0b0e6a6e-6a4b-4f0b-9a52-3f5f2b6c1d01" ' +
      'entity="5c1f0d2e-8a3b-4c7d-9e6f-1a2b3c4d5e6f" entity-type="work" ' +
      'href="/entity/work/5c1f0d2e-8a3b-4c7d-9e6f-1a2b3c4d5e6f" target="_blank" rel="noreferrer noopener">toh3887</a>';
    const body = `<p><span class="mention-container" data-type="mention" data-items="${labelledItems}">${link}</span></p>`;

    const result = await createComment({
      client,
      entityUuid: PASSAGE,
      entityType: 'passage',
      content: body,
      userUuid: AUTHOR,
    });

    expect(result.success).toBe(true);
    expect(state.comments[0].content).toBe(body);

    const unlabelledItems = JSON.stringify([
      {
        uuid: '0b0e6a6e-6a4b-4f0b-9a52-3f5f2b6c1d01',
        entity: '5c1f0d2e-8a3b-4c7d-9e6f-1a2b3c4d5e6f',
        linkType: 'work',
      },
    ]).replace(/"/g, '&quot;');
    const emptyLink = link.replace('>toh3887<', '><');
    const refused = await createComment({
      client,
      entityUuid: PASSAGE,
      entityType: 'passage',
      content: `<p><span class="mention-container" data-type="mention" data-items="${unlabelledItems}">${emptyLink}</span></p>`,
      userUuid: AUTHOR,
    });
    expect(refused).toEqual({
      success: false,
      error: 'Comment cannot be empty',
    });
  });

  it('rejects a body over the length limit without storing it', async () => {
    const { client, state } = fakeClient();

    const result = await createComment({
      client,
      entityUuid: PASSAGE,
      entityType: 'passage',
      content: `<p>${'a'.repeat(64 * 1024)}</p>`,
      userUuid: AUTHOR,
    });

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/too long/);
    expect(state.comments).toEqual([]);
  });

  it('rejects a body that is only a hidden legacy block', async () => {
    const { client, state } = fakeClient();

    const result = await createComment({
      client,
      entityUuid: PASSAGE,
      entityType: 'passage',
      content: '<div hidden data-legacy-annotation-uuid="x"></div>',
      userUuid: AUTHOR,
    });

    expect(result.error).toBe('Comment cannot be empty');
    expect(state.comments).toEqual([]);
  });

  it('checks a bibliography row against the bibliography table', async () => {
    const { client, state } = fakeClient();

    const result = await createComment({
      client,
      entityUuid: PASSAGE,
      entityType: 'bibliography',
      content: 'Which edition?',
      userUuid: AUTHOR,
    });

    expect(result.comment).toMatchObject({ entityType: 'bibliography' });
    expect(state.ops).toEqual(['select:bibliographies', 'insert:comments']);
  });

  it('checks a glossary entry against the glossaries table', async () => {
    const { client, state } = fakeClient();

    const result = await createComment({
      client,
      entityUuid: PASSAGE,
      entityType: 'glossary',
      content: 'Is this the right term?',
      userUuid: AUTHOR,
    });

    expect(result.comment).toMatchObject({ entityType: 'glossary' });
    expect(state.ops).toEqual(['select:glossaries', 'insert:comments']);
  });

  it('rejects an entity type this build does not know', async () => {
    const { client, state } = fakeClient();

    const result = await createComment({
      client,
      entityUuid: PASSAGE,
      entityType: 'authority',
      content: 'A note',
      userUuid: AUTHOR,
    });

    expect(result).toEqual({
      success: false,
      error: 'Unknown comment entity type: authority',
    });
    expect(state.ops).toEqual([]);
  });

  it('rejects an entity uuid that does not exist', async () => {
    const { client, state } = fakeClient();

    const result = await createComment({
      client,
      entityUuid: 'passage-missing',
      entityType: 'passage',
      content: 'A note',
      userUuid: AUTHOR,
    });

    expect(result.success).toBe(false);
    expect(result.error).toBe('No passage found for passage-missing');
    expect(state.comments).toEqual([]);
  });

  it('rejects empty content', async () => {
    const { client, state } = fakeClient();

    const result = await createComment({
      client,
      entityUuid: PASSAGE,
      entityType: 'passage',
      content: '   ',
      userUuid: AUTHOR,
    });

    expect(result).toEqual({
      success: false,
      error: 'Comment cannot be empty',
    });
    expect(state.ops).toEqual([]);
  });
});

describe('replyToComment', () => {
  it('inherits the scope of the comment it answers', async () => {
    const { client, state } = fakeClient({
      comments: [comment({ uuid: 'root-1', entity_uuid: 'passage-9' })],
    });

    const result = await replyToComment({
      client,
      parentUuid: 'root-1',
      content: 'Agreed',
      userUuid: OTHER,
    });

    expect(result.success).toBe(true);
    expect(result.comment).toMatchObject({
      parentUuid: 'root-1',
      entityUuid: 'passage-9',
      entityType: 'passage',
      userUuid: OTHER,
    });
    expect(state.comments).toHaveLength(2);
  });

  it('rejects a parent that does not exist', async () => {
    const { client } = fakeClient();

    const result = await replyToComment({
      client,
      parentUuid: 'root-missing',
      content: 'Agreed',
      userUuid: AUTHOR,
    });

    expect(result).toEqual({
      success: false,
      error: 'No comment found for root-missing',
    });
  });

  it('refuses to answer a comment caught in a parent cycle', async () => {
    const { client, state } = fakeClient({
      comments: [
        comment({ uuid: 'a', parent_uuid: 'b' }),
        comment({ uuid: 'b', parent_uuid: 'a' }),
      ],
    });

    const result = await replyToComment({
      client,
      parentUuid: 'a',
      content: 'Agreed',
      userUuid: AUTHOR,
    });

    expect(result.success).toBe(false);
    expect(result.error).toContain('broken or cyclic');
    expect(state.comments).toHaveLength(2);
  });
});

describe('updateComment', () => {
  it('lets the author edit, and reports the replies the comment still has', async () => {
    const { client, state } = fakeClient({
      comments: [
        comment({ uuid: 'root-1' }),
        comment({ uuid: 'reply-1', parent_uuid: 'root-1', user_uuid: OTHER }),
      ],
    });

    const result = await updateComment({
      client,
      uuid: 'root-1',
      content: 'Revised',
      userUuid: AUTHOR,
    });

    expect(result.success).toBe(true);
    expect(result.comment).toMatchObject({ content: 'Revised', replyCount: 1 });
    expect(state.comments[0].content).toBe('Revised');
  });

  it('sanitizes an edit too, not only the first write', async () => {
    const { client, state } = fakeClient({
      comments: [comment({ uuid: 'root-1' })],
    });

    await updateComment({
      client,
      uuid: 'root-1',
      content: '<p>Revised</p><img src="x" onerror="steal()" />',
      userUuid: AUTHOR,
    });

    expect(state.comments[0].content).toBe('<p>Revised</p>');
  });

  it('refuses an editor who did not write the comment, without writing', async () => {
    const { client, state } = fakeClient({ comments: [comment()] });

    const result = await updateComment({
      client,
      uuid: 'root-1',
      content: 'Revised',
      userUuid: OTHER,
    });

    expect(result).toEqual({
      success: false,
      error: 'Permission denied: only the author can edit a comment',
    });
    expect(state.ops).not.toContain('update:comments');
    expect(state.comments[0].content).toBe('A note');
  });

  it('reports an error when the database filters the update away', async () => {
    const { client } = fakeClient({
      comments: [comment()],
      refuseWrites: true,
    });

    const result = await updateComment({
      client,
      uuid: 'root-1',
      content: 'Revised',
      userUuid: AUTHOR,
    });

    expect(result.success).toBe(false);
    expect(result.error).toContain('refused');
  });
});

describe('resolveComment', () => {
  it('resolves a thread root', async () => {
    const { client, state } = fakeClient({ comments: [comment()] });

    const result = await resolveComment({
      client,
      uuid: 'root-1',
      resolved: true,
      userUuid: OTHER,
    });

    expect(result.success).toBe(true);
    expect(state.comments[0].resolved_by).toBe(OTHER);
    expect(state.comments[0].resolved_at).toEqual(expect.any(String));
  });

  it('preserves an earlier resolution made between the read and the update', async () => {
    const row = comment();
    const resolvedAt = '2026-09-15T12:00:00Z';
    const { client } = fakeClient({
      comments: [row],
      beforeUpdate: () => {
        row.resolved_at = resolvedAt;
        row.resolved_by = OTHER;
      },
    });
    const result = await resolveComment({
      client,
      uuid: row.uuid,
      resolved: true,
      userUuid: AUTHOR,
    });
    expect(result).toMatchObject({
      success: true,
      alreadyResolved: true,
      comment: { resolvedAt, resolvedBy: OTHER },
    });
    expect(row).toMatchObject({ resolved_at: resolvedAt, resolved_by: OTHER });
  });

  it('un-resolves by clearing both halves of the pair', async () => {
    const { client, state } = fakeClient({
      comments: [
        comment({ resolved_at: '2026-09-15T12:00:00Z', resolved_by: OTHER }),
      ],
    });

    const result = await resolveComment({
      client,
      uuid: 'root-1',
      resolved: false,
      userUuid: AUTHOR,
    });

    expect(result.success).toBe(true);
    expect(state.comments[0].resolved_at).toBeNull();
    expect(state.comments[0].resolved_by).toBeNull();
  });

  it('refuses a reply, which inherits its thread state', async () => {
    const { client, state } = fakeClient({
      comments: [
        comment({ uuid: 'root-1' }),
        comment({ uuid: 'reply-1', parent_uuid: 'root-1' }),
      ],
    });

    const result = await resolveComment({
      client,
      uuid: 'reply-1',
      resolved: true,
      userUuid: AUTHOR,
    });

    expect(result.success).toBe(false);
    expect(result.error).toContain('resolve its thread root instead');
    expect(state.ops).not.toContain('update:comments');
  });

  it('reports an error when the database filters the update away', async () => {
    const { client } = fakeClient({
      comments: [comment()],
      refuseWrites: true,
    });

    const result = await resolveComment({
      client,
      uuid: 'root-1',
      resolved: true,
      userUuid: AUTHOR,
    });

    expect(result.success).toBe(false);
    expect(result.error).toContain('refused');
  });
});

describe('deleteComment', () => {
  it('takes the replies with the root and names them all', async () => {
    const { client, state } = fakeClient({
      comments: [
        comment({ uuid: 'root-1' }),
        comment({ uuid: 'reply-1', parent_uuid: 'root-1', user_uuid: OTHER }),
        comment({ uuid: 'reply-2', parent_uuid: 'reply-1', user_uuid: OTHER }),
        comment({ uuid: 'root-2' }),
      ],
    });

    const result = await deleteComment({
      client,
      uuid: 'root-1',
      userUuid: AUTHOR,
    });

    expect(result.success).toBe(true);
    expect(result.deletedUuids.sort()).toEqual([
      'reply-1',
      'reply-2',
      'root-1',
    ]);
    expect(state.comments.map((row) => row.uuid)).toEqual(['root-2']);
  });

  it('names only the branch below a reply', async () => {
    const { client } = fakeClient({
      comments: [
        comment({ uuid: 'root-1' }),
        comment({ uuid: 'reply-1', parent_uuid: 'root-1' }),
        comment({ uuid: 'reply-2', parent_uuid: 'reply-1' }),
      ],
    });

    const result = await deleteComment({
      client,
      uuid: 'reply-1',
      userUuid: AUTHOR,
    });

    expect(result.deletedUuids.sort()).toEqual(['reply-1', 'reply-2']);
  });

  it('refuses an editor who did not write the comment, without writing', async () => {
    const { client, state } = fakeClient({ comments: [comment()] });

    const result = await deleteComment({
      client,
      uuid: 'root-1',
      userUuid: OTHER,
    });

    expect(result).toEqual({
      success: false,
      deletedUuids: [],
      error: 'Permission denied: only the author can delete a comment',
    });
    expect(state.comments).toHaveLength(1);
  });

  it('reports an error when the database filters the delete away', async () => {
    const { client, state } = fakeClient({
      comments: [comment()],
      refuseWrites: true,
    });

    const result = await deleteComment({
      client,
      uuid: 'root-1',
      userUuid: AUTHOR,
    });

    expect(result.success).toBe(false);
    expect(result.error).toContain('refused');
    expect(state.comments).toHaveLength(1);
  });
});

describe('setCommentTags', () => {
  it('tags a reply, by an editor who is not its author', async () => {
    const { client, state } = fakeClient({
      comments: [
        comment({ uuid: 'root-1' }),
        comment({ uuid: 'reply-1', parent_uuid: 'root-1' }),
      ],
    });

    const result = await setCommentTags({
      client,
      uuid: 'reply-1',
      tags: ['pending'],
    });

    expect(result.success).toBe(true);
    expect(state.comments[1].tags).toEqual(['pending']);
  });

  it('untags by setting none', async () => {
    const { client, state } = fakeClient({
      comments: [comment({ tags: ['pending'] })],
    });

    await setCommentTags({ client, uuid: 'root-1', tags: [] });

    expect(state.comments[0].tags).toEqual([]);
  });

  it('writes only tags, leaving resolution alone', async () => {
    const resolved = {
      resolved_at: '2026-09-15T12:00:00Z',
      resolved_by: OTHER,
    };
    const { client, state } = fakeClient({
      comments: [comment(resolved)],
    });

    await setCommentTags({ client, uuid: 'root-1', tags: ['pending'] });

    expect(state.comments[0]).toMatchObject(resolved);
  });

  it('dedupes', async () => {
    const { client, state } = fakeClient({ comments: [comment()] });

    await setCommentTags({
      client,
      uuid: 'root-1',
      tags: ['pending', 'pending'],
    });

    expect(state.comments[0].tags).toEqual(['pending']);
  });

  it('accepts any tag, normalized, with duplicates collapsed', async () => {
    const { client, state } = fakeClient({ comments: [comment()] });

    const result = await setCommentTags({
      client,
      uuid: 'root-1',
      tags: ['Link Toh 123', ' link toh 123', 'pending'],
    });

    expect(result.success).toBe(true);
    expect(state.comments[0].tags).toEqual(['link toh 123', 'pending']);
  });

  it('refuses an empty tag without writing', async () => {
    const { client, state } = fakeClient({ comments: [comment()] });

    const result = await setCommentTags({
      client,
      uuid: 'root-1',
      tags: ['pending', '  '],
    });

    expect(result.success).toBe(false);
    expect(state.ops).not.toContain('update:comments');
  });

  it('reports an error when the database filters the update away', async () => {
    const { client } = fakeClient({
      comments: [comment()],
      refuseWrites: true,
    });

    const result = await setCommentTags({
      client,
      uuid: 'root-1',
      tags: ['pending'],
    });

    expect(result.success).toBe(false);
  });
});

describe('resolveComment and tags', () => {
  it('leaves tags alone', async () => {
    const { client, state } = fakeClient({
      comments: [comment({ tags: ['pending'] })],
    });

    await resolveComment({
      client,
      uuid: 'root-1',
      resolved: true,
      userUuid: AUTHOR,
    });

    expect(state.comments[0].tags).toEqual(['pending']);
  });
});
