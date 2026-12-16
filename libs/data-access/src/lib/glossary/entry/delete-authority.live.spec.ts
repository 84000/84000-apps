/**
 * @jest-environment node
 */
// Deleting a glossary entry also removes its authority, with the authority's
// names and classifications, when nothing else uses the authority and it has
// no standard definition. Skipped unless DATA_ACCESS_LIVE=1, with
// SUPABASE_URL (a local URL), SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY and
// SUPABASE_JWT_SECRET.
import {
  Scratch,
  check,
  describeLive,
  select,
  serviceClient,
  signedInClient,
  uid,
} from '../../../live.fixture';
import type { DataClient } from '../../types';
import { getGlossaryEntry } from './read';
import {
  createGlossaryEntry,
  deleteGlossaryEntry,
  saveGlossaryEntries,
  saveGlossaryEntry,
} from './save';
import type {
  GlossaryEntry,
  GlossaryEntryNameInput,
  GlossarySaveResult,
} from './types';

type SaveOk = Extract<GlossarySaveResult, { success: true }>;
type Removed = { authorities: string[]; names: number };

const en = (content: string): GlossaryEntryNameInput => ({
  language: 'en',
  content,
  contentTransformed: null,
  termType: null,
  attestation: null,
});
const bo = (wylie: string, script: string): GlossaryEntryNameInput => ({
  ...en(wylie),
  language: 'Bo-Ltn',
  contentTransformed: script,
});

const succeeded = (result: GlossarySaveResult): SaveOk => {
  if (!result.success) {
    throw new Error(
      `refused (${result.reason}${result.field ? `, ${result.field}` : ''}): ${result.error}`,
    );
  }
  return result;
};

const removedOf = (result: SaveOk): Removed | undefined =>
  (result as SaveOk & { removed?: Removed }).removed;

describeLive('deleting a glossary entry removes its unused authority', () => {
  let db: DataClient;
  let editor: DataClient;
  let translator: DataClient;
  let s: Scratch;
  let workA: string;
  let workB: string;
  let classificationUuid: string;
  let seq = 0;

  // Rows outside what Scratch cleans up, removed before it runs.
  const relations: string[] = [];
  const sponsorships: string[] = [];
  const contributors: string[] = [];
  const projects: string[] = [];
  const versions: string[] = [];

  beforeAll(async () => {
    db = serviceClient();
    editor = signedInClient('editor');
    translator = signedInClient('translator');
    s = new Scratch(db);
    workA = await s.work();
    workB = await s.work();
    const { data, error } = await db
      .from('classifications')
      .select('uuid')
      .limit(1)
      .single();
    check(error, 'select classification');
    classificationUuid = data?.uuid as string;
  });

  afterAll(async () => {
    if (!s) return;
    const steps: [string, () => PromiseLike<{ error: unknown }>][] = [
      [
        'relations',
        () => db.from('authority_relations').delete().in('uuid', relations),
      ],
      [
        'sponsorships',
        () => db.from('work_sponsorships').delete().in('uuid', sponsorships),
      ],
      [
        'contributors',
        () => db.from('project_contributors').delete().in('uuid', contributors),
      ],
      ['projects', () => db.from('projects').delete().in('uuid', projects)],
      [
        'published glossaries',
        () =>
          db.from('published_glossaries').delete().in('version_uuid', versions),
      ],
      [
        'versions',
        () => db.from('work_versions').delete().in('uuid', versions),
      ],
    ];
    for (const [what, run] of steps) {
      const { error } = await run();
      if (error) console.warn(`cleanup (${what}): ${JSON.stringify(error)}`);
    }
    await s.cleanup();
  });

  const label = (what: string) => s.label(`${what} ${++seq}`);

  const makeEntry = async (
    workUuid: string,
    authorityUuid: string,
    names: GlossaryEntryNameInput[] = [en(label('name'))],
  ): Promise<GlossaryEntry> =>
    succeeded(
      await createGlossaryEntry({
        client: db,
        workUuid,
        entry: { uuid: uid(), authorityUuid, names },
      }),
    ).entries[0];

  /**
   * An authority used only by one new entry in `workUuid`, with two names
   * from the entry, one spare names row and a classification.
   */
  const soleAuthority = async (workUuid = workA) => {
    const auth = await s.authority();
    const entry = await makeEntry(workUuid, auth, [
      en(label('english')),
      bo(label('wylie'), 'བོད'),
    ]);
    await s.name({
      authorityUuid: auth,
      language: 'en',
      content: label('spare'),
    });
    const { error } = await db.from('authority_classifications').insert({
      authority_uuid: auth,
      classification_uuid: classificationUuid,
    });
    check(error, 'insert authority classification');
    const names = (await state(auth)).names;
    expect(names).toBeGreaterThanOrEqual(3);
    return { auth, entry, names };
  };

  /** How many rows the authority, its names and its classifications have. */
  const state = async (auth: string) => ({
    authorities: (await select(db, 'authorities', 'uuid', [auth])).length,
    names: (await select(db, 'names', 'authority_uuid', [auth])).length,
    classifications: (
      await select(db, 'authority_classifications', 'authority_uuid', [auth])
    ).length,
  });

  const gone = { authorities: 0, names: 0, classifications: 0 };

  const expectNotFound = async (workUuid: string, uuid: string) =>
    expect(await getGlossaryEntry({ client: db, workUuid, uuid })).toEqual({
      status: 'not-found',
    });

  const expectFound = async (workUuid: string, uuid: string) =>
    expect(
      (await getGlossaryEntry({ client: db, workUuid, uuid })).status,
    ).toBe('found');

  const setAuthority = async (
    auth: string,
    values: Record<string, unknown>,
  ) => {
    const { error } = await db
      .from('authorities')
      .update(values)
      .eq('uuid', auth);
    check(error, 'update authority');
  };

  describe('removes it', () => {
    it('with all its names and classifications, reporting them in removed', async () => {
      const { auth, entry, names } = await soleAuthority();

      const result = succeeded(
        await deleteGlossaryEntry({
          client: editor,
          workUuid: workA,
          uuid: entry.uuid,
        }),
      );

      expect(result.deleted).toEqual([entry.uuid]);
      expect(removedOf(result)).toEqual({ authorities: [auth], names });
      expect(await state(auth)).toEqual(gone);
      await expectNotFound(workA, entry.uuid);
    });

    it('on a dry run, reports the same removed and writes nothing', async () => {
      const { auth, entry, names } = await soleAuthority();
      const before = await state(auth);

      const dry = succeeded(
        await deleteGlossaryEntry({
          client: editor,
          workUuid: workA,
          uuid: entry.uuid,
          dryRun: true,
        }),
      );

      expect(dry.dryRun).toBe(true);
      expect(removedOf(dry)).toEqual({ authorities: [auth], names });
      expect(await state(auth)).toEqual(before);
      await expectFound(workA, entry.uuid);

      const real = succeeded(
        await deleteGlossaryEntry({
          client: editor,
          workUuid: workA,
          uuid: entry.uuid,
        }),
      );
      expect(removedOf(real)).toEqual(removedOf(dry));
      expect(await state(auth)).toEqual(gone);
    });

    it('through saveGlossaryEntries deletes', async () => {
      const { auth, entry, names } = await soleAuthority();

      const result = succeeded(
        await saveGlossaryEntries({
          client: editor,
          workUuid: workA,
          saves: [],
          deletes: [{ uuid: entry.uuid }],
        }),
      );

      expect(removedOf(result)).toEqual({ authorities: [auth], names });
      expect(await state(auth)).toEqual(gone);
      await expectNotFound(workA, entry.uuid);
    });

    it('when both of its entries are deleted in one call', async () => {
      const { auth, entry } = await soleAuthority();
      const second = await makeEntry(workA, auth);
      const names = (await state(auth)).names;

      const result = succeeded(
        await saveGlossaryEntries({
          client: editor,
          workUuid: workA,
          saves: [],
          deletes: [{ uuid: entry.uuid }, { uuid: second.uuid }],
        }),
      );

      expect([...result.deleted].sort()).toEqual(
        [entry.uuid, second.uuid].sort(),
      );
      expect(removedOf(result)).toEqual({ authorities: [auth], names });
      expect(await state(auth)).toEqual(gone);
      await expectNotFound(workA, entry.uuid);
      await expectNotFound(workA, second.uuid);
    });

    it('listing only the unused one of two authorities deleted together', async () => {
      const unused = await soleAuthority();
      const used = await soleAuthority();
      await makeEntry(workB, used.auth);
      const usedBefore = await state(used.auth);

      const result = succeeded(
        await saveGlossaryEntries({
          client: editor,
          workUuid: workA,
          saves: [],
          deletes: [{ uuid: unused.entry.uuid }, { uuid: used.entry.uuid }],
        }),
      );

      expect(removedOf(result)).toEqual({
        authorities: [unused.auth],
        names: unused.names,
      });
      expect(await state(unused.auth)).toEqual(gone);
      expect(await state(used.auth)).toEqual(usedBefore);
    });

    it.each([
      ['an empty definition', { definition: '' }],
      ['a spaces-only definition', { definition: '   ' }],
      ['a newline-and-tab definition', { definition: ' \n\t\r\n ' }],
      [
        'a label and migration note',
        { label: 'live-spec label', migration_note: 'live-spec note' },
      ],
    ])('when it has %s', async (_what, values) => {
      const { auth, entry, names } = await soleAuthority();
      await setAuthority(auth, values);

      const result = succeeded(
        await deleteGlossaryEntry({
          client: editor,
          workUuid: workA,
          uuid: entry.uuid,
        }),
      );

      expect(removedOf(result)).toEqual({ authorities: [auth], names });
      expect(await state(auth)).toEqual(gone);
    });

    it('for a caller with editor.edit only', async () => {
      const { auth, entry, names } = await soleAuthority();

      const result = succeeded(
        await deleteGlossaryEntry({
          client: translator,
          workUuid: workA,
          uuid: entry.uuid,
        }),
      );

      expect(removedOf(result)).toEqual({ authorities: [auth], names });
      expect(await state(auth)).toEqual(gone);
      await expectNotFound(workA, entry.uuid);
    });
  });

  it('does not let an editor.edit-only caller delete an authority directly', async () => {
    const auth = await s.authority();

    // Refused or silently filtered by row security: either way nothing goes.
    await translator.from('authorities').delete().eq('uuid', auth);
    expect((await state(auth)).authorities).toBe(1);

    // The same delete, by the service role, does remove it.
    const control = await db.from('authorities').delete().eq('uuid', auth);
    check(control.error, 'service delete authority');
    expect((await state(auth)).authorities).toBe(0);
  });

  describe('keeps it, with its names and classifications', () => {
    /** Ties the authority to something else; `entry` is its sole entry. */
    type Keeper = (auth: string, entry: GlossaryEntry) => Promise<void>;

    const otherAuthorityName = async () => {
      const other = await s.authority();
      const nameUuid = await s.name({
        authorityUuid: other,
        language: 'en',
        content: label('other name'),
      });
      return { other, nameUuid };
    };

    const relation = async (subject: string, object: string) => {
      const uuid = uid();
      const { error } = await db.from('authority_relations').insert({
        uuid,
        subject_uuid: subject,
        object_uuid: object,
        type: 'live-spec',
      });
      check(error, 'insert authority relation');
      relations.push(uuid);
    };

    const keepers: [string, Keeper][] = [
      [
        "when another work's entry uses it",
        async (auth) => {
          await makeEntry(workB, auth);
        },
      ],
      [
        'when a creator points at it',
        async (auth) => {
          const { nameUuid } = await otherAuthorityName();
          await s.creator({ workUuid: workB, authorityUuid: auth, nameUuid });
        },
      ],
      [
        "when another authority's glossaries row uses its name",
        async (_auth, entry) => {
          const { other } = await otherAuthorityName();
          await s.row({
            workUuid: workB,
            authorityUuid: other,
            nameUuid: entry.names[0].nameUuid,
          });
        },
      ],
      [
        "when another authority's creator uses its name",
        async (_auth, entry) => {
          const { other } = await otherAuthorityName();
          await s.creator({
            workUuid: workB,
            authorityUuid: other,
            nameUuid: entry.names[0].nameUuid,
          });
        },
      ],
      [
        'when a published glossary points at it',
        async (auth) => {
          const version = uid();
          const v = await db.from('work_versions').insert({
            uuid: version,
            work_uuid: workB,
            version: label('version'),
          });
          check(v.error, 'insert work version');
          versions.push(version);
          const { error } = await db.from('published_glossaries').insert({
            glossary_uuid: uid(),
            authority_uuid: auth,
            work_uuid: workB,
            version_uuid: version,
          });
          check(error, 'insert published glossary');
        },
      ],
      [
        'when it is the subject of an authority relation',
        async (auth) => relation(auth, (await otherAuthorityName()).other),
      ],
      [
        'when it is the object of an authority relation',
        async (auth) => relation((await otherAuthorityName()).other, auth),
      ],
      [
        'when a work sponsorship points at it',
        async (auth) => {
          const uuid = uid();
          const { error } = await db
            .from('work_sponsorships')
            .insert({ uuid, work_uuid: workB, authority_uuid: auth });
          check(error, 'insert work sponsorship');
          sponsorships.push(uuid);
        },
      ],
      [
        'when a project contributor points at it',
        async (auth) => {
          const project = uid();
          const p = await db
            .from('projects')
            .insert({ uuid: project, work_uuid: workB });
          check(p.error, 'insert project');
          projects.push(project);
          const uuid = uid();
          const { error } = await db.from('project_contributors').insert({
            uuid,
            contributor_uuid: auth,
            project_uuid: project,
            type: 'translator',
          });
          check(error, 'insert project contributor');
          contributors.push(uuid);
        },
      ],
      [
        'when it has a standard definition',
        async (auth) =>
          setAuthority(auth, { definition: 'A standard definition.' }),
      ],
      [
        'when it has a rich definition',
        async (auth) =>
          setAuthority(auth, {
            definition: null,
            definition_rich: {
              type: 'doc',
              content: [
                {
                  type: 'paragraph',
                  content: [{ type: 'text', text: 'Rich.' }],
                },
              ],
            },
          }),
      ],
    ];

    it.each(keepers)('%s', async (_what, keep) => {
      const { auth, entry } = await soleAuthority();
      await keep(auth, entry);
      const before = await state(auth);
      expect(before.authorities).toBe(1);

      const dry = succeeded(
        await deleteGlossaryEntry({
          client: editor,
          workUuid: workA,
          uuid: entry.uuid,
          dryRun: true,
        }),
      );
      expect('removed' in dry).toBe(false);

      const result = succeeded(
        await deleteGlossaryEntry({
          client: editor,
          workUuid: workA,
          uuid: entry.uuid,
        }),
      );

      expect(result.deleted).toEqual([entry.uuid]);
      expect('removed' in result).toBe(false);
      expect(await state(auth)).toEqual(before);
      await expectNotFound(workA, entry.uuid);
    });

    it('when one of its two entries in this work is deleted, then removes it with the second', async () => {
      const { auth, entry } = await soleAuthority();
      const second = await makeEntry(workA, auth);
      const before = await state(auth);

      const first = succeeded(
        await deleteGlossaryEntry({
          client: editor,
          workUuid: workA,
          uuid: entry.uuid,
        }),
      );
      expect('removed' in first).toBe(false);
      expect(await state(auth)).toEqual(before);
      await expectNotFound(workA, entry.uuid);

      const last = succeeded(
        await deleteGlossaryEntry({
          client: editor,
          workUuid: workA,
          uuid: second.uuid,
        }),
      );
      expect(removedOf(last)).toEqual({
        authorities: [auth],
        names: before.names,
      });
      expect(await state(auth)).toEqual(gone);
    });
  });

  describe('saves that do not delete an entry', () => {
    it('never remove an authority, even one a relink leaves unused', async () => {
      const { auth, entry } = await soleAuthority();
      const target = await s.authority();
      const idle = await s.authority();
      await s.name({
        authorityUuid: idle,
        language: 'en',
        content: label('idle'),
      });
      const idleBefore = await state(idle);

      const relinked = succeeded(
        await saveGlossaryEntry({
          client: editor,
          workUuid: workA,
          before: entry,
          after: { authorityUuid: target },
        }),
      );
      expect(relinked.entries[0].authorityUuid).toBe(target);
      expect('removed' in relinked).toBe(false);
      expect((await state(auth)).authorities).toBe(1);
      expect((await state(auth)).classifications).toBe(1);

      const created = succeeded(
        await createGlossaryEntry({
          client: editor,
          workUuid: workA,
          entry: { authorityUuid: target, names: [en(label('created'))] },
        }),
      );
      expect('removed' in created).toBe(false);
      expect(await state(idle)).toEqual(idleBefore);
      expect((await state(auth)).authorities).toBe(1);
    });

    it('keep the authority when one call deletes its entry and creates another on it', async () => {
      const { auth, entry } = await soleAuthority();
      const before = await state(auth);
      const newUuid = uid();
      const call = (dryRun: boolean) =>
        saveGlossaryEntries({
          client: editor,
          workUuid: workA,
          saves: [
            {
              uuid: newUuid,
              create: true,
              change: {
                authorityUuid: auth,
                names: [en(label('replacement'))],
              },
            },
          ],
          deletes: [{ uuid: entry.uuid }],
          dryRun,
        });

      const dry = succeeded(await call(true));
      expect('removed' in dry).toBe(false);
      expect(await state(auth)).toEqual(before);

      const result = succeeded(await call(false));
      expect(result.deleted).toEqual([entry.uuid]);
      expect('removed' in result).toBe(false);
      const after = await state(auth);
      expect(after.authorities).toBe(1);
      expect(after.classifications).toBe(before.classifications);
      expect(after.names).toBeGreaterThanOrEqual(before.names);
      await expectNotFound(workA, entry.uuid);
      await expectFound(workA, newUuid);
    });
  });
});
