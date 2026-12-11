/**
 * @jest-environment node
 */
// Comment mentions through data-access, against a local Supabase. A mention is the editor's `mention` node inline in the
// comment body. Skipped unless DATA_ACCESS_LIVE=1, with SUPABASE_URL (local),
// SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY and SUPABASE_JWT_SECRET (from
// `supabase status -o env` in infra). Every comment the spec writes sits on
// passage 1.13 of the test work and is deleted afterwards.
import { randomUUID } from 'node:crypto';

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
  searchEntities,
  setCommentTags,
  updateComment,
  type EntitySearchResultType,
} from '../../index';

const EDITOR = '33333333-3333-3333-3333-333333333333';
const TEST_WORK = 'f09e7249-07a1-496e-8662-665e80f5461c';

const attr = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

type Target = { entity: string; linkType: string; label: string };

/** A mention, as the shared node serializes it. */
const mention = ({ entity, linkType, label }: Target, id = randomUUID()) =>
  `<span class="mention-container" data-type="mention" data-items="${attr(
    JSON.stringify([{ uuid: id, entity, linkType, displayText: label }]),
  )}"><a class="mention-link" type="mention" uuid="${id}" entity="${entity}" ` +
  `entity-type="${linkType}" href="/entity/${linkType}/${entity}" ` +
  `target="_blank" rel="noreferrer noopener">${label}</a></span>`;

const workMention = (work: string, label: string, id = randomUUID()) =>
  mention({ entity: work, linkType: 'work', label }, id);

describeLive('comment mentions in data-access', () => {
  let svc: ReturnType<typeof serviceClient>;
  let editor: ReturnType<typeof signedInClient>;
  /** The comments the current test wrote; deleted after each test. */
  const written: string[] = [];
  let host: string;
  let w251: string;

  beforeAll(async () => {
    svc = serviceClient();
    editor = signedInClient('editor');
    const { data: work, error } = await svc
      .from('work_toh')
      .select('work_uuid')
      .eq('toh_clean', 'toh251');
    check(error, 'resolve toh251');
    w251 = work?.[0].work_uuid as string;
    const { data: passage } = await svc
      .from('passages')
      .select('uuid')
      .eq('work_uuid', TEST_WORK)
      .eq('label', '1.13');
    host = passage?.[0].uuid as string;
    expect(w251 && host).toBeTruthy();
  });

  afterEach(async () => {
    if (written.length) {
      const { error } = await svc.from('comments').delete().in('uuid', written);
      check(error, 'delete spec comments');
      written.length = 0;
    }
  });

  const write = async (content: string): Promise<string> => {
    const result = await createComment({
      client: editor,
      entityUuid: host,
      entityType: 'passage',
      content,
      userUuid: EDITOR,
    });
    if (result.comment) written.push(result.comment.uuid);
    expect(result.error).toBeUndefined();
    return result.comment?.uuid as string;
  };

  /** A comment's mentions; a failed read fails the test. */
  const mentionsOf = async (...commentUuids: string[]) => {
    const map = await getCommentMentions({ client: editor, commentUuids });
    if (!map) throw new Error('the mentions read failed');
    return map;
  };

  const found = async (
    args: Omit<Parameters<typeof getCommentsMentioning>[0], 'client'>,
    client = editor,
  ) =>
    ((await getCommentsMentioning({ client, ...args })) ?? [])
      .map((r) => r.comment.uuid)
      .filter((u) => written.includes(u));

  // A comment's mentions as structured data.
  it('reads the mentions a written body holds', async () => {
    const id = randomUUID();
    const uuid = await write(`<p>see ${workMention(w251, 'toh251', id)}</p>`);
    const plain = await write('<p>no mention</p>');
    const map = await mentionsOf(uuid, plain);
    expect(map.get(uuid)).toEqual([
      expect.objectContaining({
        uuid: id,
        entity: w251,
        linkType: 'work',
        workUuid: w251,
        toh: 'toh251',
        label: 'toh251',
      }),
    ]);
    expect(map.get(plain) ?? []).toEqual([]);
  });

  // By Toh in its usual spellings; nothing for an unknown Toh or
  // for the published source.
  it('finds a mentioning comment by Toh in any spelling, and nothing for an unknown Toh or published', async () => {
    const uuid = await write(`<p>${workMention(w251, 'toh251')}</p>`);
    for (const toh of ['toh251', 'Toh 251', '251']) {
      expect(await found({ toh })).toEqual([uuid]);
    }
    expect(await found({ workUuid: w251 })).toEqual([uuid]);
    expect(
      await getCommentsMentioning({ client: editor, toh: 'toh99999' }),
    ).toEqual([]);
    expect(await found({ toh: 'toh251', source: 'published' })).toEqual([]);
  });

  // At the database: a body written by any path (as the backfill
  // will write it) is found, and the lookup always follows the body.
  it('finds a body written straight to the table, and stops finding it once the mention is edited out', async () => {
    const uuid = randomUUID();
    const { error } = await svc.from('comments').insert({
      uuid,
      entity_uuid: host,
      entity_type: 'passage',
      content: `<p>direct</p><p>${workMention(w251, 'Toh 251')}</p>`,
      user_uuid: EDITOR,
      tags: ['pending'],
    });
    check(error, 'insert comment');
    written.push(uuid);
    expect(await found({ toh: 'toh251', tag: 'pending' })).toEqual([uuid]);
    expect((await mentionsOf(uuid)).get(uuid)?.[0]).toMatchObject({
      entity: w251,
      label: 'Toh 251',
    });

    const edited = await updateComment({
      client: editor,
      uuid,
      content: '<p>direct, no longer a mention</p>',
      userUuid: EDITOR,
    });
    expect(edited.success).toBe(true);
    expect(await found({ toh: 'toh251' })).toEqual([]);
  });

  // Comments are read under the comments table's read policy.
  it('lets a reader with editor.read find mentions, and an anonymous client none', async () => {
    const uuid = await write(`<p>${workMention(w251, 'toh251')}</p>`);
    expect(await found({ toh: 'toh251' }, signedInClient('manager'))).toEqual([
      uuid,
    ]);
    const anon = anonClient();
    if (anon) expect(await found({ toh: 'toh251' }, anon)).toEqual([]);
  });

  // Every comment that mentions a work or anything in it, by work uuid or Toh,
  // filtered by tag and resolved state, with where it sits. Targets come from
  // the search the editor's `@` list uses.
  describe('across a work', () => {
    const ids: Record<string, string> = {};
    let w145: string;
    let w145Host: string; // a passage of toh145, to hang comments on
    let glossaryEntry: string;

    const find = async (
      query: string,
      type: EntitySearchResultType,
      scope: { workUuid?: string; toh?: string } = {},
    ): Promise<Target> => {
      const [hit] = await searchEntities({
        client: editor,
        query,
        types: [type],
        limit: 5,
        source: 'draft',
        ...scope,
      });
      if (!hit) throw new Error(`search found no ${type} for ${query}`);
      // probe: a scoped target really is in the work asked for
      if (scope.workUuid) expect(hit.workUuid).toBe(scope.workUuid);
      return { entity: hit.uuid, linkType: hit.type, label: hit.label };
    };

    const rows = async (
      args: Omit<Parameters<typeof getCommentsMentioning>[0], 'client'>,
    ) => {
      const list = await getCommentsMentioning({ client: editor, ...args });
      if (!list) throw new Error('the mentioning read failed');
      const mine = Object.values(ids);
      return list.filter((r) => mine.includes(r.comment.uuid));
    };
    /** The comments written here that a lookup finds, by their names here. */
    const names = async (args: Parameters<typeof rows>[0]) =>
      (await rows(args))
        .map(
          (r) => Object.entries(ids).find(([, u]) => u === r.comment.uuid)?.[0],
        )
        .sort();

    beforeAll(async () => {
      const scope = { workUuid: TEST_WORK, toh: 'toh90001' };
      const work251 = await find('toh251', 'work');
      w145 = (await find('toh145', 'work')).entity;
      const testWork = {
        entity: TEST_WORK,
        linkType: 'work',
        label: 'toh90001',
      };
      const passage = await find('1.50', 'passage', scope);
      const folio = await find('F.2.a', 'folio', scope);
      const glossary = await find('lotus', 'glossary', scope);
      const bibliography = await find('pad ma', 'bibliography', scope);
      glossaryEntry = glossary.entity;
      const { data: first } = await svc
        .from('passages')
        .select('uuid')
        .eq('work_uuid', w145)
        .eq('type', 'translation')
        .order('sort')
        .limit(1);
      w145Host = first?.[0]?.uuid as string;
      expect(w145Host).toBeTruthy();

      const create = async (
        name: string,
        content: string,
        on = { entityUuid: w145Host, entityType: 'passage' },
      ) => {
        const result = await createComment({
          client: editor,
          ...on,
          content,
          userUuid: EDITOR,
        });
        expect(result.error).toBeUndefined();
        ids[name] = result.comment?.uuid as string;
      };

      // a: the whole test work, and toh251. Resolved.
      await create('a', `<p>${mention(testWork)} and ${mention(work251)}</p>`);
      // b: a reply to a, a passage of the test work. Tagged pending.
      const reply = await replyToComment({
        client: editor,
        parentUuid: ids['a'],
        content: `<p>at ${mention(passage)}</p>`,
        userUuid: EDITOR,
      });
      expect(reply.error).toBeUndefined();
      ids['b'] = reply.comment?.uuid as string;
      // c: a folio and a passage of the test work. Tagged pending, open.
      await create('c', `<p>${mention(folio)} ${mention(passage)}</p>`);
      // d, e: a glossary entry, a bibliography entry of the test work.
      await create('d', `<p>${mention(glossary)}</p>`);
      await create('e', `<p>${mention(bibliography)}</p>`);
      // f: names toh90001 in text only, and mentions toh251.
      await create('f', `<p>toh90001 is like ${mention(work251)}</p>`);
      // g: sits on the test work and mentions nothing.
      await create('g', '<p>no mention, on the test work</p>', {
        entityUuid: host,
        entityType: 'passage',
      });
      // h: sits on a glossary entry of the test work and mentions toh251.
      await create('h', `<p>${mention(work251)}</p>`, {
        entityUuid: glossaryEntry,
        entityType: 'glossary',
      });

      for (const uuid of [ids['b'], ids['c']]) {
        const tagged = await setCommentTags({
          client: editor,
          uuid,
          tags: ['pending'],
        });
        expect(tagged.success).toBe(true);
      }
      const resolved = await resolveComment({
        client: editor,
        uuid: ids['a'],
        resolved: true,
        userUuid: EDITOR,
      });
      expect(resolved.success).toBe(true);
    });

    afterAll(async () => {
      const { error } = await svc
        .from('comments')
        .delete()
        .in('uuid', Object.values(ids));
      check(error, 'delete spec comments');
    });

    it('finds every comment mentioning the work or anything in it, by uuid or Toh, once each', async () => {
      const expected = ['a', 'b', 'c', 'd', 'e'];
      expect(await names({ workUuid: TEST_WORK })).toEqual(expected);
      expect(await names({ toh: 'toh90001' })).toEqual(expected);
      // either Toh of a work catalogued twice
      expect(await names({ toh: 'toh90002' })).toEqual(expected);
      // c mentions the work twice and is listed once
      const byWork = await rows({ workUuid: TEST_WORK });
      expect(byWork.filter((r) => r.comment.uuid === ids['c'])).toHaveLength(1);

      expect(await names({ toh: 'toh251' })).toEqual(['a', 'f', 'h']);
      expect(await names({ workUuid: w251 })).toEqual(['a', 'f', 'h']);
      // a work nobody mentions
      expect(await names({ workUuid: w145 })).toEqual([]);
    });

    it('filters by tag and by resolved state, a reply following its thread', async () => {
      expect(await names({ workUuid: TEST_WORK, tag: 'pending' })).toEqual([
        'b',
        'c',
      ]);
      expect(await names({ workUuid: TEST_WORK, resolved: true })).toEqual([
        'a',
        'b',
      ]);
      expect(await names({ workUuid: TEST_WORK, resolved: false })).toEqual([
        'c',
        'd',
        'e',
      ]);
      expect(
        await names({ toh: 'toh90001', tag: 'pending', resolved: false }),
      ).toEqual(['c']);
    });

    it('gives the work and passage each comment sits on', async () => {
      const byWork = await rows({ workUuid: TEST_WORK });
      const a = byWork.find((r) => r.comment.uuid === ids['a']);
      expect(a).toMatchObject({ workUuid: w145, passageUuid: w145Host });
      const h = (await rows({ toh: 'toh251' })).find(
        (r) => r.comment.uuid === ids['h'],
      );
      expect(h?.workUuid).toBe(TEST_WORK);
      expect(h?.passageUuid).toBeUndefined();
    });
  });
});
