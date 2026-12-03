/**
 * @jest-environment node
 */
// The `apply-shared-edits` tool against a local Supabase: a dry run sent back
// as a real call, names edited in place, and the save function's permission
// check.
//
// Skipped unless DATA_ACCESS_LIVE=1. Needs SUPABASE_URL (local),
// SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY and SUPABASE_JWT_SECRET.
import { z } from 'zod';
import type { DataClient } from '@eightyfourthousand/data-access';
import type { McpToolDefinition } from '../../types';
import { createGetGlossaryTermTool } from '../read/get-glossary-term';
import { createWriteTools } from './index';
import {
  Scratch,
  describeLive,
  select,
  serviceClient,
  signedInClient,
} from '@eightyfourthousand/data-access/live-fixture';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

const DEFINITION = 'The original standard definition.';

describeLive('apply-shared-edits tool, live', () => {
  let c: { db: DataClient; editor: DataClient; translator: DataClient };
  let s: Scratch;

  beforeAll(() => {
    c = {
      db: serviceClient(),
      editor: signedInClient('editor'),
      translator: signedInClient('translator'),
    };
    s = new Scratch(c.db);
  });

  afterAll(async () => {
    await s?.cleanup();
    if (s) {
      expect(await s.leftovers()).toEqual({
        works: 0,
        passages: 0,
        creators: 0,
        authorities: 0,
        names: 0,
        glossaries: 0,
      });
    }
  });

  /** Calls a tool as the MCP server does: input parsed by the tool's schema. */
  const call = async (
    client: DataClient,
    name: string,
    args: Record<string, unknown>,
  ) => {
    const tool = [
      ...createWriteTools(client),
      createGetGlossaryTermTool(client),
    ].find((t) => t.name === name) as McpToolDefinition;
    if (!tool) throw new Error(`no tool named ${name}`);
    const input = z.object(tool.inputSchema as Any).parse(args);
    const result: Any = await tool.handler(input as never, {} as never);
    return {
      isError: result.isError === true,
      body: JSON.parse(result.content[0].text as string),
    };
  };

  const shared = (client: DataClient, ops: unknown[], dryRun?: boolean) =>
    call(client, 'apply-shared-edits', { ops, dryRun });

  /** Dry-runs `ops` as the editor and returns each op's `affected`. */
  const affectedOf = async (ops: Record<string, unknown>[]) => {
    const dry = await shared(c.editor, ops, true);
    expect(dry.isError).toBe(false);
    return (dry.body.ops as Any[]).map((op) => op.affected);
  };

  const one = async (table: string, uuid: string) =>
    (await select(c.db, table, 'uuid', [uuid]))[0];

  /** Every scratch row, with the creators of the scratch works. */
  const world = async () => ({
    ...(await s.snapshot()),
    creators: await select(c.db, 'creators', 'work_uuid', s.works),
  });

  /** An authority used by entries in two works and a creator, and a decoy. */
  const authorityFixture = async () => {
    const auth = await s.authority();
    const decoyAuth = await s.authority();
    const { error } = await c.db
      .from('authorities')
      .update({ definition: DEFINITION, headword_language: 'Sa-Ltn' })
      .eq('uuid', auth);
    if (error) throw new Error(`seed authority: ${error.message}`);
    const workA = await s.work();
    const workB = await s.work();
    const name = (authorityUuid: string, what: string) =>
      s.name({ authorityUuid, language: 'en', content: s.label(what) });
    const a1 = await s.row({
      workUuid: workA,
      authorityUuid: auth,
      nameUuid: await name(auth, 'a1'),
      termType: 'translationMain',
    });
    await s.row({
      workUuid: workA,
      authorityUuid: auth,
      nameUuid: await name(auth, 'a1 alternative'),
      rootUuid: a1,
      termType: 'translationAlternative',
    });
    await s.row({
      workUuid: workA,
      authorityUuid: auth,
      nameUuid: await name(auth, 'a3'),
      termType: 'translationMain',
    });
    await s.row({
      workUuid: workB,
      authorityUuid: auth,
      nameUuid: await name(auth, 'b1'),
      termType: 'translationMain',
    });
    await s.row({
      workUuid: workA,
      authorityUuid: decoyAuth,
      nameUuid: await name(decoyAuth, 'decoy'),
      termType: 'translationMain',
    });
    await s.creator({
      workUuid: workA,
      authorityUuid: auth,
      nameUuid: await name(auth, 'creator name'),
    });
    return { auth };
  };

  /** A name used by entries in two works and a creator, and a decoy. */
  const nameFixture = async () => {
    const auth = await s.authority();
    const content = s.label('shared name original');
    const nameUuid = await s.name({
      authorityUuid: auth,
      language: 'en',
      content,
    });
    const workA = await s.work();
    const workB = await s.work();
    const entryA = await s.row({
      workUuid: workA,
      authorityUuid: auth,
      nameUuid,
      termType: 'translationMain',
    });
    const entryB = await s.row({
      workUuid: workB,
      authorityUuid: auth,
      nameUuid,
      termType: 'translationMain',
    });
    await s.row({
      workUuid: workB,
      authorityUuid: auth,
      nameUuid: await s.name({
        authorityUuid: auth,
        language: 'en',
        content: s.label('unshared name'),
      }),
      termType: 'translationAlternative',
      rootUuid: entryB,
    });
    await s.creator({ workUuid: workA, authorityUuid: auth, nameUuid });
    return { auth, nameUuid, content, workA, workB, entryA, entryB };
  };

  it('applies an authority edit sent back with the dry run affected list, touching no entry or name', async () => {
    const f = await authorityFixture();
    const stored = await one('authorities', f.auth);
    const headword = s.label('renamed headword');
    const op = {
      op: 'update-authority',
      uuid: f.auth,
      set: {
        headword,
        headwordLanguage: 'Bo-Ltn',
        definition: 'The applied definition.',
      },
      expect: {
        headword: stored['headword'],
        headwordLanguage: stored['headword_language'],
        definition: stored['definition'],
      },
    };
    const [affected] = await affectedOf([op]);
    const before = await s.snapshot();

    const res = await shared(c.editor, [{ ...op, affected }]);

    expect(res.isError).toBe(false);
    expect(res.body).toMatchObject({ success: true, dryRun: false });
    expect(res.body.ops[0].before).toMatchObject({
      headword: stored['headword'],
      definition: DEFINITION,
    });
    expect(res.body.ops[0].after).toMatchObject({
      headword,
      headwordLanguage: 'Bo-Ltn',
      definition: 'The applied definition.',
    });
    expect(await one('authorities', f.auth)).toMatchObject({
      headword,
      headword_language: 'Bo-Ltn',
      definition: 'The applied definition.',
    });
    const after = await s.snapshot();
    expect(after.glossaries).toEqual(before.glossaries);
    expect(after.names).toEqual(before.names);
  });

  it('edits a shared name in place, so entries in both works read the new name', async () => {
    const f = await nameFixture();
    const content = s.label('renamed in place');
    const op = {
      op: 'update-name',
      uuid: f.nameUuid,
      set: { content },
      expect: { content: f.content },
    };
    const [affected] = await affectedOf([op]);
    const namesOf = () => select(c.db, 'names', 'authority_uuid', [f.auth]);
    const namesBefore = await namesOf();

    const res = await shared(c.editor, [{ ...op, affected }]);

    expect(res.isError).toBe(false);
    expect(res.body).toMatchObject({ success: true, dryRun: false });
    expect(res.body.ops[0].before.content).toBe(f.content);
    expect(res.body.ops[0].after.content).toBe(content);
    const namesAfter = await namesOf();
    expect(namesAfter.map((n) => n['uuid']).sort()).toEqual(
      namesBefore.map((n) => n['uuid']).sort(),
    );
    expect(await one('names', f.nameUuid)).toMatchObject({ content });
    const rows = await select(c.db, 'glossaries', 'uuid', [f.entryA, f.entryB]);
    expect(rows.map((r) => r['name_uuid'])).toEqual([f.nameUuid, f.nameUuid]);
    for (const [uuid, workUuid] of [
      [f.entryA, f.workA],
      [f.entryB, f.workB],
    ]) {
      const term = await call(c.editor, 'get-glossary-term', {
        uuid,
        source: 'draft',
      });
      expect(term.isError).toBe(false);
      expect(term.body).toMatchObject({
        workUuid,
        names: { english: content },
      });
    }
  });

  it('refuses a translator calling apply_shared_save with 42501 and writes nothing, while an editor can', async () => {
    const a = await authorityFixture();
    const n = await nameFixture();
    const renamed = s.label('changed by a test');
    const [affA, affN] = await affectedOf([
      {
        op: 'update-authority',
        uuid: a.auth,
        set: { definition: 'Changed by a test.' },
        expect: { definition: DEFINITION },
      },
      {
        op: 'update-name',
        uuid: n.nameUuid,
        set: { content: renamed },
        expect: { content: n.content },
      },
    ]);
    const ids = (affected: Any) => ({
      entries: affected.works.flatMap((w: Any) =>
        w.entries.map((e: Any) => e.uuid),
      ),
      creators: affected.works.flatMap((w: Any) =>
        w.creators.map((cr: Any) => cr.uuid),
      ),
    });
    const authorities = [
      {
        uuid: a.auth,
        set: { definition: 'Changed by a test.' },
        expected: { definition: DEFINITION },
        affected: ids(affA),
      },
    ];
    const names = [
      {
        uuid: n.nameUuid,
        set: { content: renamed },
        expected: { content: n.content },
        affected: ids(affN),
      },
    ];
    const rpc = (client: DataClient, args: Record<string, unknown>) =>
      client.rpc('apply_shared_save' as never, args as never);
    const before = await world();

    for (const args of [
      { p_authorities_update: authorities },
      { p_names_update: names },
    ]) {
      const { error } = await rpc(c.translator, args);
      expect(error?.code).toBe('42501');
      expect(await world()).toEqual(before);
    }

    expect(
      (await rpc(c.editor, { p_authorities_update: authorities })).error,
    ).toBeNull();
    expect((await one('authorities', a.auth))['definition']).toBe(
      'Changed by a test.',
    );
    expect((await rpc(c.editor, { p_names_update: names })).error).toBeNull();
    expect((await one('names', n.nameUuid))['content']).toBe(renamed);
  });
});
