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
  /** Mention payloads the write functions were given, by comment uuid. */
  mentions: Map<string, unknown[]>;
  /** One entry per statement, as `<action>:<table>`. */
  ops: string[];
  /** An RLS-filtered UPDATE or DELETE: succeeds, affects nothing, no error. */
  refuseWrites: boolean;
  error?: { message: string };
};

type Row = Record<string, unknown>;

class FakeQueryBuilder {
  private action?: 'select' | 'insert' | 'update' | 'delete';
  private payload: Row = {};
  private eqFilters: [string, string][] = [];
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
    if (this.table === 'comment_mentions') {
      return [...this.state.mentions].flatMap(([comment_uuid, items]) =>
        items.map((item, position) => ({
          uuid: `${comment_uuid}-mention-${position}`,
          comment_uuid,
          position,
          toh: 'toh1',
          ...(item as Row),
        })),
      );
    }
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
      return eqMatches && inMatches;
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

/**
 * The comment write functions: `create_comment` inserts a row and
 * `update_comment` sets its body, each recording the mentions it was given.
 * An RLS refusal of the update raises 42501, as the function does.
 */
const fakeRpc = (state: FakeState, name: string, args: Row) => {
  state.ops.push(`rpc:${name}`);
  if (state.error) return { data: null, error: state.error };

  if (name === 'create_comment') {
    const uuid = `comment-${state.comments.length + 1}`;
    state.comments.push({
      uuid,
      parent_uuid: (args['p_parent_uuid'] as string) ?? null,
      entity_uuid: args['p_entity_uuid'] as string,
      entity_type: args['p_entity_type'] as CommentDTO['entity_type'],
      content: args['p_content'] as string,
      user_uuid: args['p_user_uuid'] as string,
      resolved_at: null,
      resolved_by: null,
      created_at: '2026-09-16T00:00:00Z',
      updated_at: '2026-09-16T00:00:00Z',
      tags: [],
    });
    const mentions = args['p_mentions'] as unknown[];
    if (mentions.length > 0) state.mentions.set(uuid, mentions);
    return { data: uuid, error: null };
  }

  if (name === 'update_comment') {
    if (state.refuseWrites) {
      return { data: null, error: { code: '42501', message: 'refused' } };
    }
    const uuid = args['p_uuid'] as string;
    const row = state.comments.find((comment) => comment.uuid === uuid);
    if (row) row.content = args['p_content'] as string;
    const mentions = args['p_mentions'] as unknown[] | null;
    if (mentions) {
      if (mentions.length > 0) state.mentions.set(uuid, mentions);
      else state.mentions.delete(uuid);
    }
    return { data: uuid, error: null };
  }

  throw new Error(`Unexpected rpc ${name}`);
};

const fakeClient = (overrides: Partial<FakeState> = {}) => {
  const state: FakeState = {
    comments: [],
    passages: [{ uuid: PASSAGE }],
    mentions: new Map(),
    ops: [],
    refuseWrites: false,
    ...overrides,
  };

  const client = {
    from: (table: string) => new FakeQueryBuilder(state, table),
    rpc: (name: string, args: Row) =>
      Promise.resolve(fakeRpc(state, name, args)),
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
    expect(state.ops).toContain('rpc:create_comment');
    expect(state.ops[0]).toBe('select:bibliographies');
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
    expect(state.ops).toContain('rpc:create_comment');
    expect(state.ops[0]).toBe('select:glossaries');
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
    expect(state.ops).not.toContain('rpc:update_comment');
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

describe('mentions', () => {
  const WORK = '0b9f2b3e-5c1a-4e8f-9d2a-7c6b5a4f3e21';
  const MENTIONED = '5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a';

  it('writes a comment and its mentions in one call, Toh and folio normalized', async () => {
    const { client, state } = fakeClient();

    const result = await createComment({
      client,
      entityUuid: PASSAGE,
      entityType: 'passage',
      content: 'See',
      userUuid: AUTHOR,
      mentions: [
        { workUuid: WORK, toh: 'Toh 3887', folio: 'f.111.B' },
        { workUuid: WORK, passageUuid: MENTIONED },
      ],
    });

    expect(result.success).toBe(true);
    expect(state.ops.filter((op) => op.startsWith('rpc:'))).toEqual([
      'rpc:create_comment',
    ]);
    expect(state.mentions.get(result.comment?.uuid as string)).toEqual([
      { work_uuid: WORK, toh: 'toh3887', folio: 'F.111.b' },
      { work_uuid: WORK, passage_uuid: MENTIONED },
    ]);
    expect(result.comment?.mentions).toHaveLength(2);
  });

  it('accepts a comment that is only a mention', async () => {
    const { client, state } = fakeClient();

    const result = await createComment({
      client,
      entityUuid: PASSAGE,
      entityType: 'passage',
      content: '',
      userUuid: AUTHOR,
      mentions: [{ workUuid: WORK }],
    });

    expect(result.success).toBe(true);
    expect(state.comments[0].content).toBe('');
  });

  it('refuses a mention narrowed to both a folio and a passage, without writing', async () => {
    const { client, state } = fakeClient();

    const result = await replyToComment({
      client,
      parentUuid: 'root-1',
      content: 'See',
      userUuid: AUTHOR,
      mentions: [{ workUuid: WORK, folio: 'F.1.a', passageUuid: MENTIONED }],
    });

    expect(result.success).toBe(false);
    expect(state.ops).toEqual([]);
  });

  it('refuses a mention naming no work or too many mentions, without writing', async () => {
    const { client, state } = fakeClient();
    const write = (mentions: { workUuid: string }[]) =>
      createComment({
        client,
        entityUuid: PASSAGE,
        entityType: 'passage',
        content: 'See',
        userUuid: AUTHOR,
        mentions,
      });

    expect((await write([{ workUuid: 'toh3887' }])).error).toContain(
      'Not a work',
    );
    expect(
      (await write(Array.from({ length: 21 }, () => ({ workUuid: WORK }))))
        .error,
    ).toContain('at most 20');
    expect(state.ops).toEqual([]);
  });

  it('refuses a folio it cannot read, without writing', async () => {
    const { client, state } = fakeClient();

    const result = await createComment({
      client,
      entityUuid: PASSAGE,
      entityType: 'passage',
      content: 'See',
      userUuid: AUTHOR,
      mentions: [{ workUuid: WORK, folio: 'folio 3' }],
    });

    expect(result.error).toContain('Not a folio');
    expect(state.ops).toEqual([]);
  });

  it('keeps mentions on an edit that does not name them, and clears them with []', async () => {
    const { client, state } = fakeClient({
      comments: [comment({ uuid: 'root-1' })],
      mentions: new Map([['root-1', [{ work_uuid: WORK }]]]),
    });

    await updateComment({
      client,
      uuid: 'root-1',
      content: 'Revised',
      userUuid: AUTHOR,
    });
    expect(state.mentions.has('root-1')).toBe(true);

    await updateComment({
      client,
      uuid: 'root-1',
      content: 'Revised',
      userUuid: AUTHOR,
      mentions: [],
    });
    expect(state.mentions.has('root-1')).toBe(false);
  });

  it('lets an edit empty the body while a mention stays, but not otherwise', async () => {
    const { client } = fakeClient({
      comments: [comment({ uuid: 'root-1' }), comment({ uuid: 'root-2' })],
      mentions: new Map([['root-1', [{ work_uuid: WORK }]]]),
    });

    const kept = await updateComment({
      client,
      uuid: 'root-1',
      content: '',
      userUuid: AUTHOR,
    });
    const bare = await updateComment({
      client,
      uuid: 'root-2',
      content: '',
      userUuid: AUTHOR,
    });

    expect(kept.success).toBe(true);
    expect(bare.success).toBe(false);
  });
});
