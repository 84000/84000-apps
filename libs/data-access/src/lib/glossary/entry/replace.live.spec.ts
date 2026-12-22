/**
 * @jest-environment node
 */
// Replacing in a work's glossary definitions against a local Supabase, as a
// signed-in editor. Skipped unless DATA_ACCESS_LIVE=1, with SUPABASE_URL (a
// local URL), SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY and
// SUPABASE_JWT_SECRET.
import {
  Scratch,
  check,
  describeLive,
  select,
  serviceClient,
  signedInClient,
} from '../../../live.fixture';
import type { DataClient } from '../../types';
import { replaceInGlossaryDefinitions } from './replace';
import { getWorkGlossaryDefinitions } from './work-definitions';

describeLive('replaceInGlossaryDefinitions (local Supabase)', () => {
  let db: DataClient;
  let editor: DataClient;
  let scratch: Scratch;

  beforeAll(() => {
    db = serviceClient();
    editor = signedInClient('editor');
    scratch = new Scratch(db);
  });

  afterAll(() => scratch.cleanup());

  const entry = async (
    workUuid: string,
    authorityUuid: string,
    name: string,
    definition: string | null,
    definitionRend: string | null = null,
  ) =>
    scratch.row({
      workUuid,
      authorityUuid,
      nameUuid: await scratch.name({
        authorityUuid,
        language: 'en',
        content: name,
      }),
      termType: 'translationMain',
      definition,
      definitionRend,
    });

  const stored = async (uuid: string) =>
    (await select(db, 'glossaries', 'uuid', [uuid]))[0]['definition'];

  it('replaces in every entry, hidden definitions too, and nothing else', async () => {
    const [work, other] = [await scratch.work(), await scratch.work()];
    const authority = await scratch.authority();
    check(
      (
        await db
          .from('authorities')
          .update({ definition: '<p>A sage.</p>' })
          .eq('uuid', authority)
      ).error,
      'set the standard definition',
    );
    const shown = await entry(
      work,
      authority,
      'sage',
      '<p>A sage, a Sage.</p>',
    );
    const hidden = await entry(
      work,
      authority,
      'ascetic',
      '<p>Another sage.</p>',
      'overrideWithStandard',
    );
    const elsewhere = await entry(other, authority, 'x', '<p>A sage.</p>');

    const definitions = await getWorkGlossaryDefinitions({
      client: editor,
      workUuid: work,
    });
    expect(definitions?.map(({ name }) => name)).toEqual(['ascetic', 'sage']);

    const result = await replaceInGlossaryDefinitions({
      client: editor,
      workUuid: work,
      searchText: 'sage',
      replaceText: 'seer',
    });

    expect(result).toMatchObject({ success: true, replacedOccurrenceCount: 2 });
    expect(await stored(shown)).toBe('<p>A seer, a Sage.</p>');
    expect(await stored(hidden)).toBe('<p>Another seer.</p>');
    expect(await stored(elsewhere)).toBe('<p>A sage.</p>');
    expect(await select(db, 'authorities', 'uuid', [authority])).toMatchObject([
      { definition: '<p>A sage.</p>' },
    ]);
    expect(
      await select(db, 'names', 'authority_uuid', [authority], 'content'),
    ).toContainEqual({ content: 'sage' });
  });

  it('replaces one occurrence, and refuses one whose definition changed', async () => {
    const work = await scratch.work();
    const authority = await scratch.authority();
    const definition = '<p>one one</p>';
    const uuid = await entry(work, authority, 'one', definition);
    const start = 4;
    const replace = () =>
      replaceInGlossaryDefinitions({
        client: editor,
        workUuid: work,
        searchText: 'one',
        replaceText: 'two',
        occurrence: { entryUuid: uuid, start, definition },
      });

    expect(await replace()).toMatchObject({
      success: true,
      entries: [{ uuid, definition: '<p>one two</p>' }],
    });
    expect(await replace()).toMatchObject({ success: false, reason: 'stale' });
    expect(await stored(uuid)).toBe('<p>one two</p>');
  });

  it('refuses a user who may only read', async () => {
    const work = await scratch.work();
    const authority = await scratch.authority();
    const uuid = await entry(work, authority, 'one', '<p>one</p>');

    const result = await replaceInGlossaryDefinitions({
      client: signedInClient('manager'),
      workUuid: work,
      searchText: 'one',
      replaceText: 'two',
    });

    expect(result).toMatchObject({ success: false, reason: 'forbidden' });
    expect(await stored(uuid)).toBe('<p>one</p>');
  });
});
