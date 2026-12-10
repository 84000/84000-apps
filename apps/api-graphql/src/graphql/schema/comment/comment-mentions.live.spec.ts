/**
 * @jest-environment node
 */
// DEV-978 acceptance: comment mentions through the real GraphQL schema and
// resolvers, in process, against a local Supabase as the seeded editor. Skipped
// unless DATA_ACCESS_LIVE=1 with SUPABASE_URL (local), SUPABASE_ANON_KEY,
// SUPABASE_JWT_SECRET and SUPABASE_SERVICE_ROLE_KEY set (supabase status -o env
// in infra). The spec's comments are deleted afterwards.
import { loadFilesSync } from '@graphql-tools/load-files';
import { mergeTypeDefs } from '@graphql-tools/merge';
import { makeExecutableSchema } from '@graphql-tools/schema';
import { graphql } from 'graphql';
import { join } from 'node:path';

import {
  check,
  describeLive,
  serviceClient,
  signedInClient,
} from '@eightyfourthousand/data-access/live-fixture';
import type { GraphQLContext } from '../../context';
import { createLoaders } from '../../loaders';
import { resolvers } from '../../resolvers';

jest.mock('@eightyfourthousand/lib-editing', () => ({
  blockFromPassage: () => null,
}));

const EDITOR = '33333333-3333-3333-3333-333333333333';
const TEST_WORK = 'f09e7249-07a1-496e-8662-665e80f5461c';

const schema = makeExecutableSchema({
  typeDefs: mergeTypeDefs(
    loadFilesSync(join(__dirname, '..'), {
      extensions: ['graphql'],
      recursive: true,
    }),
  ),
  resolvers,
});

const MENTION = 'uuid workUuid toh folio passageUuid passageLabel label';

describeLive('GraphQL comment mentions (DEV-978 acceptance)', () => {
  const written: string[] = [];
  // Built before the tests rather than while they are collected, so a run
  // without the live environment skips them instead of failing.
  let svc: ReturnType<typeof serviceClient>;
  let ctx: GraphQLContext;
  beforeAll(() => {
    svc = serviceClient();
    const supabase = signedInClient('editor');
    ctx = {
      supabase,
      loaders: createLoaders(supabase, 'draft'),
      source: 'draft',
      session: { claims: { role: 'editor' }, userId: EDITOR, email: '' },
    } as unknown as GraphQLContext;
  });

  const run = async (
    source: string,
    variableValues: Record<string, unknown> = {},
  ) => {
    const result = await graphql({
      schema,
      source,
      variableValues,
      contextValue: ctx,
    });
    expect(result.errors).toBeUndefined();
    return result.data as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  };

  let hostPassage: string;
  let w251: string;
  let w145: string;
  let passage: { uuid: string; label: string };

  const workByToh = async (toh: string) => {
    const { data, error } = await svc
      .from('work_toh')
      .select('work_uuid')
      .eq('toh_clean', toh);
    check(error, `resolve ${toh}`);
    return data?.[0].work_uuid as string;
  };

  beforeAll(async () => {
    w251 = await workByToh('toh251');
    w145 = await workByToh('toh145');
    const { data } = await svc
      .from('passages')
      .select('uuid, label')
      .eq('work_uuid', TEST_WORK)
      .in('label', ['1.13', '1.50']);
    hostPassage = data?.find((p) => p.label === '1.13')?.uuid;
    passage = data?.find((p) => p.label === '1.50') as typeof passage;
  });

  afterAll(async () => {
    if (written.length) {
      const { error } = await svc.from('comments').delete().in('uuid', written);
      check(error, 'delete spec comments');
    }
  });

  const create = async (content: string, mentions?: unknown[]) => {
    const data = await run(
      `mutation ($input: CreateCommentInput!) {
         createComment(input: $input) {
           success error comment { uuid content mentions { ${MENTION} } }
         }
       }`,
      {
        input: {
          entityUuid: hostPassage,
          entityType: 'passage',
          content,
          mentions,
        },
      },
    );
    expect(data['createComment'].error).toBeNull();
    const comment = data['createComment'].comment;
    written.push(comment.uuid);
    return comment;
  };

  // criterion 6: the mentions come back as structured data, body alongside.
  it('returns mentions as structured data next to the body, on write and on read', async () => {
    const created = await create('<p>see also</p>', [
      { workUuid: w251 },
      { workUuid: w145, toh: 'toh847', folio: 'F.111.b' },
      { workUuid: TEST_WORK, toh: 'toh90001', passageUuid: passage.uuid },
    ]);
    expect(created.content).toContain('see also');
    const read = (
      await run(
        `query ($uuid: ID!) { comment(uuid: $uuid) { content mentions { ${MENTION} } } }`,
        { uuid: created.uuid },
      )
    )['comment'];
    expect(read.content).toContain('see also');
    expect(read.mentions).toHaveLength(3);
    expect(read.mentions[0]).toMatchObject({
      workUuid: w251,
      toh: 'toh251',
      folio: null,
      passageUuid: null,
      label: 'Toh 251',
    });
    expect(read.mentions[1]).toMatchObject({
      workUuid: w145,
      toh: 'toh847',
      folio: 'F.111.b',
      label: 'Toh 847, F.111.b',
    });
    expect(read.mentions[2]).toMatchObject({
      workUuid: TEST_WORK,
      passageUuid: passage.uuid,
      passageLabel: passage.label,
      label: `Toh 90001, ${passage.label}`,
    });
  });

  // criterion 6 / 5: a comment without mentions has an empty list, not null.
  it('returns an empty mentions list for a comment without mentions', async () => {
    const plain = await create('<p>plain</p>');
    expect(plain.mentions).toEqual([]);
  });

  // criteria 1, 6: replies and edits take mentions (absent = unchanged, [] = clear).
  it('writes mentions on replies and edits', async () => {
    const root = await create('<p>root</p>');
    const reply = (
      await run(
        `mutation ($p: ID!, $m: [CommentMentionInput!]) {
           replyToComment(parentUuid: $p, content: "<p>reply</p>", mentions: $m) {
             success comment { uuid mentions { label } }
           }
         }`,
        { p: root.uuid, m: [{ workUuid: w251 }] },
      )
    )['replyToComment'];
    expect(reply.success).toBe(true);
    written.push(reply.comment.uuid);
    expect(
      reply.comment.mentions.map((m: { label: string }) => m.label),
    ).toEqual(['Toh 251']);

    const edit = async (mentions?: unknown[]) =>
      (
        await run(
          `mutation ($u: ID!, $m: [CommentMentionInput!]) {
             updateComment(uuid: $u, content: "<p>edited</p>", mentions: $m) {
               success comment { mentions { label } }
             }
           }`,
          { u: reply.comment.uuid, m: mentions },
        )
      )['updateComment'].comment.mentions.map(
        (m: { label: string }) => m.label,
      );
    expect(await edit()).toEqual(['Toh 251']);
    expect(
      await edit([{ workUuid: w145, toh: 'toh145', folio: 'F.2.a' }]),
    ).toEqual(['Toh 145, F.2.a']);
    expect(await edit([])).toEqual([]);
  });

  // criterion 7: commentsMentioning by Toh or work, tag, resolved; with where
  // each comment sits.
  it('lists the comments that mention a work, filtered by tag and resolved state, with their host', async () => {
    const a = await create('<p>a</p>', [
      { workUuid: w251 },
      { workUuid: w251, folio: 'F.3.b' },
    ]);
    const b = await create('<p>b</p>', [{ workUuid: w251 }]);
    const tagged = await svc
      .from('comments')
      .update({ tags: ['pending'] })
      .eq('uuid', b.uuid);
    check(tagged.error, 'tag');
    await run(
      `mutation ($u: ID!) { resolveComment(uuid: $u, resolved: true) { success } }`,
      { u: a.uuid },
    );

    const query = `query ($toh: String, $workUuid: ID, $tag: String, $resolved: Boolean) {
      commentsMentioning(toh: $toh, workUuid: $workUuid, tag: $tag, resolved: $resolved) {
        workUuid passageUuid comment { uuid mentions { label } }
      }
    }`;
    const ids = async (vars: Record<string, unknown>) =>
      (
        (await run(query, vars))['commentsMentioning'] as {
          comment: { uuid: string };
        }[]
      )
        .map((r) => r.comment.uuid)
        .filter((u) => [a.uuid, b.uuid].includes(u))
        .sort();
    const both = [a.uuid, b.uuid].sort();

    expect(await ids({ toh: 'toh251' })).toEqual(both);
    expect(await ids({ workUuid: w251 })).toEqual(both);
    expect(await ids({ toh: 'toh251', tag: 'pending' })).toEqual([b.uuid]);
    expect(await ids({ toh: 'toh251', resolved: true })).toEqual([a.uuid]);
    expect(await ids({ toh: 'toh251', resolved: false })).toEqual([b.uuid]);

    const rows = (await run(query, { toh: 'toh251' }))['commentsMentioning'];
    const hit = rows.find(
      (r: { comment: { uuid: string } }) => r.comment.uuid === a.uuid,
    );
    expect(hit.workUuid).toBe(TEST_WORK);
    expect(hit.passageUuid).toBe(hostPassage);
    // one result per comment, though `a` mentions the work twice
    expect(
      rows.filter(
        (r: { comment: { uuid: string } }) => r.comment.uuid === a.uuid,
      ),
    ).toHaveLength(1);
  });
});
