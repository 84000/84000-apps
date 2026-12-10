/**
 * @jest-environment node
 */
// DEV-978 acceptance: comment mentions through the data-access write and read
// functions, against a local Supabase. Skipped unless DATA_ACCESS_LIVE=1, with
// SUPABASE_URL (local), SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY and
// SUPABASE_JWT_SECRET (from `supabase status -o env` in infra).
//
// Targets are seeded works: toh251 (published), toh145 + toh847 (one work, two
// Tohs) and the test work toh90001 (no published version). Every comment the
// spec writes sits on a passage of the test work and is deleted afterwards
// (its mentions go with it).
import {
  anonClient,
  check,
  describeLive,
  serviceClient,
  signedInClient,
} from '../../live.fixture';
import {
  createComment,
  getCommentMentions,
  getCommentsMentioning,
  replyToComment,
  resolveComment,
  updateComment,
} from '../../index';

const EDITOR = '33333333-3333-3333-3333-333333333333';
const TEST_WORK = 'f09e7249-07a1-496e-8662-665e80f5461c';

describeLive('comment mentions (DEV-978 acceptance)', () => {
  // Built before the tests rather than while they are collected, so a run
  // without the live environment skips them instead of failing.
  let svc: ReturnType<typeof serviceClient>;
  let editor: ReturnType<typeof signedInClient>;
  beforeAll(() => {
    svc = serviceClient();
    editor = signedInClient('editor');
  });
  const written: string[] = [];
  let hostPassage: string;
  let w251: string;
  let w145: string;
  let passage: { uuid: string; label: string };

  const workByToh = async (toh: string): Promise<string> => {
    const { data, error } = await svc
      .from('work_toh')
      .select('work_uuid')
      .eq('toh_clean', toh);
    check(error, `resolve ${toh}`);
    expect(data).toHaveLength(1);
    return data?.[0].work_uuid as string;
  };

  /** A thread root on the host passage, optionally with mentions. */
  const write = async (
    content: string,
    mentions?: Parameters<typeof createComment>[0]['mentions'],
  ): Promise<string> => {
    const result = await createComment({
      client: editor,
      entityUuid: hostPassage,
      entityType: 'passage',
      content,
      userUuid: EDITOR,
      mentions,
    });
    expect(result.error).toBeUndefined();
    expect(result.success).toBe(true);
    const uuid = result.comment?.uuid as string;
    written.push(uuid);
    return uuid;
  };

  const mentionsOf = async (uuid: string) => {
    const map = await getCommentMentions({
      client: editor,
      commentUuids: [uuid],
    });
    expect(map).not.toBeNull();
    return map?.get(uuid) ?? [];
  };

  beforeAll(async () => {
    w251 = await workByToh('toh251');
    w145 = await workByToh('toh145');
    expect(await workByToh('toh847')).toBe(w145);
    const { data: host, error } = await svc
      .from('passages')
      .select('uuid')
      .eq('work_uuid', TEST_WORK)
      .eq('label', '1.13');
    check(error, 'host passage');
    hostPassage = host?.[0].uuid as string;
    const { data: target } = await svc
      .from('passages')
      .select('uuid, label')
      .eq('work_uuid', TEST_WORK)
      .eq('label', '1.50');
    passage = target?.[0] as { uuid: string; label: string };
    expect(passage?.label).toBe('1.50');
  });

  afterAll(async () => {
    if (written.length) {
      const { error } = await svc.from('comments').delete().in('uuid', written);
      check(error, 'delete spec comments');
    }
  });

  // criteria 1, 2, 3, 6: a comment saved with mentions of a whole work, of a
  // folio and of a passage reads back with structured data and a readable label,
  // the target work's publication status notwithstanding.
  it('stores mentions of a work, a folio and a passage, in order, with readable labels', async () => {
    const uuid = await write('<p>see also</p>', [
      { workUuid: w251 },
      { workUuid: w145, toh: 'toh847', folio: 'F.111.b' },
      { workUuid: TEST_WORK, toh: 'toh90001', passageUuid: passage.uuid },
    ]);
    const mentions = await mentionsOf(uuid);
    expect(mentions).toHaveLength(3);
    expect(mentions[0]).toMatchObject({
      workUuid: w251,
      toh: 'toh251',
      label: 'Toh 251',
    });
    expect(mentions[0].folio ?? null).toBeNull();
    expect(mentions[0].passageUuid ?? null).toBeNull();
    expect(mentions[1]).toMatchObject({
      workUuid: w145,
      toh: 'toh847',
      folio: 'F.111.b',
      label: 'Toh 847, F.111.b',
    });
    expect(mentions[2]).toMatchObject({
      workUuid: TEST_WORK,
      toh: 'toh90001',
      passageUuid: passage.uuid,
      label: `Toh 90001, ${passage.label}`,
    });
  });

  // criterion 4 and 6 ("the body text stays available alongside")
  it('keeps the free-text body next to the mentions', async () => {
    const uuid = await write('<p>check the colophon first</p>', [
      { workUuid: w251 },
    ]);
    const { data, error } = await svc
      .from('comments')
      .select('content')
      .eq('uuid', uuid)
      .single();
    check(error, 'read body');
    expect(data?.content).toContain('check the colophon first');
  });

  // criterion 1/4 edge: a mention can stand alone; a comment with neither a
  // mention nor text is still refused.
  it('accepts a mention with an empty body, and refuses an empty comment with no mention', async () => {
    const uuid = await write('', [{ workUuid: w251 }]);
    expect(await mentionsOf(uuid)).toHaveLength(1);
    const empty = await createComment({
      client: editor,
      entityUuid: hostPassage,
      entityType: 'passage',
      content: '',
      userUuid: EDITOR,
    });
    if (empty.comment) written.push(empty.comment.uuid);
    expect(empty.success).toBe(false);
  });

  // criterion 2 edge: a mention narrows to a folio or a passage, never both,
  // and a passage must be of the mentioned work.
  it('rejects a mention with a folio and a passage, or a passage of another work, and writes nothing', async () => {
    const before = await svc
      .from('comments')
      .select('uuid', { count: 'exact', head: true });
    const both = await createComment({
      client: editor,
      entityUuid: hostPassage,
      entityType: 'passage',
      content: '<p>both narrowings</p>',
      userUuid: EDITOR,
      mentions: [
        { workUuid: TEST_WORK, folio: 'F.1.a', passageUuid: passage.uuid },
      ],
    });
    const wrongWork = await createComment({
      client: editor,
      entityUuid: hostPassage,
      entityType: 'passage',
      content: '<p>wrong work passage</p>',
      userUuid: EDITOR,
      mentions: [{ workUuid: w251, passageUuid: passage.uuid }],
    });
    // Track whatever got written, so a wrongly accepted write is cleaned up.
    for (const r of [both, wrongWork]) {
      if (r.comment) written.push(r.comment.uuid);
    }
    expect(both.success).toBe(false);
    expect(wrongWork.success).toBe(false);
    const after = await svc
      .from('comments')
      .select('uuid', { count: 'exact', head: true });
    expect(after.count).toBe(before.count);
  });

  // criterion 1: "writing or editing" — a reply can carry mentions, and an
  // edit adds, replaces and clears them (absent = unchanged).
  it('carries mentions on replies and across edits', async () => {
    const root = await write('<p>root</p>');
    const reply = await replyToComment({
      client: editor,
      parentUuid: root,
      content: '<p>reply</p>',
      userUuid: EDITOR,
      mentions: [{ workUuid: w251 }],
    });
    expect(reply.success).toBe(true);
    const replyUuid = reply.comment?.uuid as string;
    expect(await mentionsOf(replyUuid)).toHaveLength(1);

    // absent: unchanged
    const kept = await updateComment({
      client: editor,
      uuid: replyUuid,
      content: '<p>reply v2</p>',
      userUuid: EDITOR,
    });
    expect(kept.success).toBe(true);
    expect((await mentionsOf(replyUuid)).map((m) => m.label)).toEqual([
      'Toh 251',
    ]);
    // a list replaces
    await updateComment({
      client: editor,
      uuid: replyUuid,
      content: '<p>reply v3</p>',
      userUuid: EDITOR,
      mentions: [{ workUuid: w145, toh: 'toh145', folio: 'F.2.a' }],
    });
    expect((await mentionsOf(replyUuid)).map((m) => m.label)).toEqual([
      'Toh 145, F.2.a',
    ]);
    // [] clears
    await updateComment({
      client: editor,
      uuid: replyUuid,
      content: '<p>reply v4</p>',
      userUuid: EDITOR,
      mentions: [],
    });
    expect(await mentionsOf(replyUuid)).toEqual([]);
  });

  // criterion 5 at the data level: a comment without mentions reads back with none.
  it('reads no mentions for a comment that has none', async () => {
    const uuid = await write('<p>plain</p>');
    const map = await getCommentMentions({
      client: editor,
      commentUuids: [uuid],
    });
    expect(map).not.toBeNull();
    expect(map?.get(uuid) ?? []).toEqual([]);
  });

  // criterion 7: every comment that mentions a work, by Toh or uuid, filtered by
  // tag and resolved state, with the work and passage each sits on.
  describe('getCommentsMentioning', () => {
    let a: string; // root, mentions w251 twice (whole work, then a folio)
    let b: string; // reply under a, tagged pending
    let c: string; // mentions w145 by its second Toh
    let d: string; // names toh251 in its text only

    beforeAll(async () => {
      a = await write('<p>a</p>', [
        { workUuid: w251 },
        { workUuid: w251, folio: 'F.3.b' },
      ]);
      const reply = await replyToComment({
        client: editor,
        parentUuid: a,
        content: '<p>b</p>',
        userUuid: EDITOR,
        mentions: [{ workUuid: w251 }],
      });
      b = reply.comment?.uuid as string;
      written.push(b);
      const tagged = await svc
        .from('comments')
        .update({ tags: ['pending'] })
        .eq('uuid', b);
      check(tagged.error, 'tag reply');
      c = await write('<p>c</p>', [{ workUuid: w145, toh: 'toh847' }]);
      d = await write('<p>toh251</p>');
      const resolved = await resolveComment({
        client: editor,
        uuid: a,
        resolved: true,
        userUuid: EDITOR,
      });
      expect(resolved.success).toBe(true);
    });

    const uuids = async (args: Parameters<typeof getCommentsMentioning>[0]) =>
      ((await getCommentsMentioning(args)) ?? [])
        .map((r) => r.comment.uuid)
        .sort();
    const mine = (list: string[]) =>
      list.filter((u) => [a, b, c, d].includes(u)).sort();

    it('finds mentioning comments by Toh in any spelling and by work uuid, once each', async () => {
      const expected = [a, b].sort();
      for (const toh of ['toh251', 'Toh 251', '251']) {
        expect(mine(await uuids({ client: editor, toh }))).toEqual(expected);
      }
      const byWork = await uuids({ client: editor, workUuid: w251 });
      expect(mine(byWork)).toEqual(expected);
      expect(new Set(byWork).size).toBe(byWork.length);
      // a comment is found through either Toh of the work it mentions
      expect(mine(await uuids({ client: editor, toh: 'toh145' }))).toEqual([c]);
      expect(mine(await uuids({ client: editor, toh: 'toh847' }))).toEqual([c]);
    });

    it('filters by tag and by resolved state (a reply follows its thread)', async () => {
      expect(
        mine(await uuids({ client: editor, toh: 'toh251', tag: 'pending' })),
      ).toEqual([b]);
      expect(
        mine(await uuids({ client: editor, toh: 'toh251', resolved: true })),
      ).toEqual([a, b].sort());
      expect(
        mine(await uuids({ client: editor, toh: 'toh251', resolved: false })),
      ).toEqual([]);
      expect(
        mine(await uuids({ client: editor, workUuid: w145, resolved: false })),
      ).toEqual([c]);
    });

    it('reports the work and passage each comment sits on', async () => {
      const results =
        (await getCommentsMentioning({ client: editor, toh: 'toh251' })) ?? [];
      const hit = results.find((r) => r.comment.uuid === a);
      expect(hit?.workUuid).toBe(TEST_WORK);
      expect(hit?.passageUuid).toBe(hostPassage);
    });

    it('finds nothing for a work nobody mentions, and nothing for an anonymous client', async () => {
      const nobody = await workByToh('toh8');
      expect(
        await getCommentsMentioning({ client: editor, workUuid: nobody }),
      ).toEqual([]);
      const anon = anonClient();
      if (anon) {
        const seen =
          (await getCommentsMentioning({ client: anon, toh: 'toh251' })) ?? [];
        expect(mine(seen.map((r) => r.comment.uuid))).toEqual([]);
      }
    });

    it('lets a user with editor.read (and not editor.edit) read mentions but not write them', async () => {
      const manager = signedInClient('manager');
      const seen =
        (await getCommentsMentioning({ client: manager, toh: 'toh251' })) ?? [];
      expect(mine(seen.map((r) => r.comment.uuid))).toEqual([a, b].sort());
      const refused = await createComment({
        client: manager,
        entityUuid: hostPassage,
        entityType: 'passage',
        content: '<p>manager mention</p>',
        userUuid: '22222222-2222-2222-2222-222222222222',
        mentions: [{ workUuid: w251 }],
      });
      if (refused.comment) written.push(refused.comment.uuid);
      expect(refused.success).toBe(false);
    });
  });
});
