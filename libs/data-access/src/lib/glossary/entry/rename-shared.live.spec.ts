/**
 * @jest-environment node
 */
// Renaming a shared name for one entry only, by any
// user with editor.edit, through `saveGlossaryEntry` against a local Supabase.
// Skipped unless DATA_ACCESS_LIVE=1, with SUPABASE_URL (local),
// SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY and SUPABASE_JWT_SECRET.
//
// `signedInClient('editor')` holds editor.edit and editor.admin;
// `signedInClient('translator')` holds editor.edit only; neither role matters
// for a rename. Fixtures are written
// with the service client and removed by `Scratch.cleanup`.
import {
  Scratch,
  describeLive,
  select,
  serviceClient,
  signedInClient,
  uid,
} from '../../../live.fixture';
import type { DataClient } from '../../types';
import { getGlossaryEntry } from './read';
import { createGlossaryEntry, saveGlossaryEntry } from './save';
import type {
  GlossaryEntry,
  GlossaryEntryName,
  GlossaryEntryNameInput,
  GlossarySaveResult,
} from './types';

const en = (
  content: string,
  o: Partial<GlossaryEntryNameInput> = {},
): GlossaryEntryNameInput => ({
  language: 'en',
  content,
  contentTransformed: null,
  termType: null,
  attestation: null,
  ...o,
});
const main = (content: string, o: Partial<GlossaryEntryNameInput> = {}) =>
  en(content, { termType: 'translationMain', ...o });
const alt = (content: string, o: Partial<GlossaryEntryNameInput> = {}) =>
  en(content, { termType: 'translationAlternative', ...o });

const succeeded = (result: GlossarySaveResult) => {
  if (!result.success) {
    throw new Error(
      `refused (${result.reason}${result.field ? `, ${result.field}` : ''}): ${result.error}`,
    );
  }
  return result;
};

const nameOf = (entry: GlossaryEntry, content: string): GlossaryEntryName => {
  const found = entry.names.find((x) => x.content === content);
  if (!found) {
    throw new Error(
      `entry has no name "${content}" (has ${entry.names.map((n) => n.content).join(', ')})`,
    );
  }
  return found;
};

/** The entry's names with the one at `glossaryUuid` given new text. */
const renamed = (
  entry: GlossaryEntry,
  glossaryUuid: string,
  content: string,
  contentTransformed?: string,
): GlossaryEntryName[] =>
  entry.names.map((n) =>
    n.glossaryUuid === glossaryUuid
      ? {
          ...n,
          content,
          ...(contentTransformed !== undefined ? { contentTransformed } : {}),
        }
      : n,
  );

describeLive('Renaming shared names', () => {
  let db: DataClient;
  let admin: DataClient;
  let translator: DataClient;
  let s: Scratch;
  let work: string;
  let otherWork: string;
  let thirdWork: string;

  beforeAll(async () => {
    db = serviceClient();
    admin = signedInClient('editor');
    translator = signedInClient('translator');
    s = new Scratch(db);
    work = await s.work();
    otherWork = await s.work();
    thirdWork = await s.work();
  });

  afterAll(async () => {
    await s?.cleanup();
  });

  const makeEntry = async (
    workUuid: string,
    authorityUuid: string,
    names: GlossaryEntryNameInput[],
  ): Promise<GlossaryEntry> =>
    succeeded(
      await createGlossaryEntry({
        client: db,
        workUuid,
        entry: { uuid: uid(), authorityUuid, names },
      }),
    ).entries[0];

  const readEntry = async (workUuid: string, uuid: string) => {
    const read = await getGlossaryEntry({ client: db, workUuid, uuid });
    if (read.status !== 'found') {
      throw new Error(`${uuid} read as ${read.status}`);
    }
    return read.entry;
  };

  const nameRow = async (uuid: string) =>
    (await select(db, 'names', 'uuid', [uuid]))[0];

  const namesOfAuthority = async (authorityUuid: string) =>
    select(db, 'names', 'authority_uuid', [authorityUuid]);

  const editors = (): [string, DataClient][] => [
    ['admin', admin],
    ['translator', translator],
  ];

  const save = (
    client: DataClient,
    workUuid: string,
    before: GlossaryEntry,
    names: GlossaryEntryName[],
  ) => saveGlossaryEntry({ client, workUuid, before, after: { names } });

  // Criterion 1: any editor.edit user renames a shared name; only this entry changes.
  it('an editor renames a main English name shared by another work and a creator, for this entry only, with or without editor.admin', async () => {
    for (const [role, client] of editors()) {
      const auth = await s.authority();
      const e = await makeEntry(work, auth, [
        main(`Shared main ${role}`),
        alt('own alt'),
      ]);
      const shared = nameOf(e, `Shared main ${role}`).nameUuid;
      const elsewhere = await makeEntry(otherWork, auth, [
        main(`Shared main ${role}`, { nameUuid: shared }),
      ]);
      const creator = await s.creator({
        workUuid: thirdWork,
        authorityUuid: auth,
        nameUuid: shared,
      });
      const elsewhereBefore = await readEntry(otherWork, elsewhere.uuid);

      const result = succeeded(
        await save(
          client,
          work,
          e,
          renamed(
            e,
            nameOf(e, `Shared main ${role}`).glossaryUuid,
            `Renamed main ${role}`,
          ),
        ),
      );

      const after = await readEntry(work, e.uuid);
      expect(after).toEqual(result.entries[0]);
      const renamedName = nameOf(after, `Renamed main ${role}`);
      expect(renamedName.glossaryUuid).toBe(
        nameOf(e, `Shared main ${role}`).glossaryUuid,
      );
      expect(renamedName.nameUuid).not.toBe(shared);
      expect(after.names.some((n) => n.content === `Shared main ${role}`)).toBe(
        false,
      );
      // Everyone else keeps the old row, and its text.
      expect(await nameRow(shared)).toMatchObject({
        content: `Shared main ${role}`,
      });
      expect(await readEntry(otherWork, elsewhere.uuid)).toEqual(
        elsewhereBefore,
      );
      expect(
        (await select(db, 'creators', 'uuid', [creator]))[0],
      ).toMatchObject({ name_uuid: shared });
    }
  });

  it('an editor, with or without editor.admin, renames a shared alternative, Tibetan, Sanskrit and Pali name, each for this entry only', async () => {
    const cases: {
      label: string;
      input: GlossaryEntryNameInput;
      to: { content: string; contentTransformed?: string };
    }[] = [
      {
        label: 'alternative',
        input: alt('shared alternative'),
        to: { content: 'renamed alternative' },
      },
      {
        label: 'Tibetan',
        input: en('lha', { language: 'Bo-Ltn', contentTransformed: 'ལྷ།' }),
        to: { content: 'lha mo', contentTransformed: 'ལྷ་མོ།' },
      },
      {
        label: 'Sanskrit',
        input: en('deva', { language: 'Sa-Ltn' }),
        to: { content: 'devī' },
      },
      {
        label: 'Pali',
        input: en('devatā', { language: 'Pi-Ltn' }),
        to: { content: 'devaputta' },
      },
    ];
    for (const [role, client] of editors())
      for (const { label, input, to } of cases) {
        const auth = await s.authority();
        const e = await makeEntry(work, auth, [main(`root ${label}`), input]);
        const before = nameOf(e, input.content);
        const elsewhere = await makeEntry(otherWork, auth, [
          main(`other root ${label}`),
          { ...input, nameUuid: before.nameUuid },
        ]);
        const elsewhereBefore = await readEntry(otherWork, elsewhere.uuid);
        const rowBefore = await nameRow(before.nameUuid);

        const result = await save(
          client,
          work,
          e,
          renamed(e, before.glossaryUuid, to.content, to.contentTransformed),
        );
        expect({ role, label, success: result.success }).toEqual({
          role,
          label,
          success: true,
        });

        const after = await readEntry(work, e.uuid);
        const now = nameOf(after, to.content);
        expect(now.glossaryUuid).toBe(before.glossaryUuid);
        expect(now.language).toBe(input.language);
        if (to.contentTransformed) {
          expect(now.contentTransformed).toBe(to.contentTransformed);
        }
        expect(now.nameUuid).not.toBe(before.nameUuid);
        expect(await nameRow(before.nameUuid)).toEqual(rowBefore);
        expect(await readEntry(otherWork, elsewhere.uuid)).toEqual(
          elsewhereBefore,
        );
      }
  });

  // Criterion 2: the new text links an existing row by DEV-1001's match.
  it('a renamed shared name links the oldest public row with that text, never an internal one', async () => {
    const auth = await s.authority();
    // Oldest first: an internal row, then two public rows with the target text.
    await s.name({
      authorityUuid: auth,
      language: 'en',
      content: 'heavens',
      internal: true,
    });
    const oldestPublic = await s.name({
      authorityUuid: auth,
      language: 'en',
      content: 'heavens',
      internal: false,
    });
    await s.name({ authorityUuid: auth, language: 'en', content: 'heavens' });
    const tibetanTarget = await s.name({
      authorityUuid: auth,
      language: 'Bo-Ltn',
      content: 'mtho ris',
      contentTransformed: 'མཐོ་རིས།',
    });

    const e = await makeEntry(work, auth, [
      main('heaven'),
      en('lha yul', { language: 'Bo-Ltn', contentTransformed: 'ལྷ་ཡུལ།' }),
    ]);
    const mainName = nameOf(e, 'heaven');
    const tibetan = nameOf(e, 'lha yul');
    await makeEntry(otherWork, auth, [
      main('heaven', { nameUuid: mainName.nameUuid }),
      en('lha yul', {
        language: 'Bo-Ltn',
        contentTransformed: 'ལྷ་ཡུལ།',
        nameUuid: tibetan.nameUuid,
      }),
    ]);
    const rowsBefore = (await namesOfAuthority(auth)).length;

    const first = succeeded(
      await save(admin, work, e, renamed(e, mainName.glossaryUuid, 'heavens')),
    );
    const mid = first.entries[0];
    succeeded(
      await save(
        admin,
        work,
        mid,
        renamed(mid, tibetan.glossaryUuid, 'mtho ris', 'མཐོ་རིས།'),
      ),
    );

    const after = await readEntry(work, e.uuid);
    expect(nameOf(after, 'heavens').nameUuid).toBe(oldestPublic);
    // Tibetan matches by its Wylie `content`.
    expect(nameOf(after, 'mtho ris').nameUuid).toBe(tibetanTarget);
    expect((await namesOfAuthority(auth)).length).toBe(rowsBefore);
    expect(await nameRow(mainName.nameUuid)).toMatchObject({
      content: 'heaven',
    });
    expect(await nameRow(tibetan.nameUuid)).toMatchObject({
      content: 'lha yul',
    });
  });

  it('a renamed shared name whose text only an internal row has gets a new row', async () => {
    const auth = await s.authority();
    const secret = await s.name({
      authorityUuid: auth,
      language: 'en',
      content: 'secret name',
      internal: true,
    });
    const e = await makeEntry(work, auth, [main('public name')]);
    const shared = nameOf(e, 'public name');
    await makeEntry(otherWork, auth, [
      main('public name', { nameUuid: shared.nameUuid }),
    ]);

    succeeded(
      await save(
        admin,
        work,
        e,
        renamed(e, shared.glossaryUuid, 'secret name'),
      ),
    );
    const now = nameOf(await readEntry(work, e.uuid), 'secret name');
    expect(now.nameUuid).not.toBe(secret);
    expect(now.nameUuid).not.toBe(shared.nameUuid);
    expect((await nameRow(now.nameUuid))['internal']).not.toBe(true);
    expect(await nameRow(shared.nameUuid)).toMatchObject({
      content: 'public name',
    });
  });

  it('a names row only this entry uses is edited in place, keeping its uuid', async () => {
    const auth = await s.authority();
    const e = await makeEntry(work, auth, [main('solo name'), alt('solo alt')]);
    const solo = nameOf(e, 'solo name');

    succeeded(
      await save(admin, work, e, renamed(e, solo.glossaryUuid, 'solo renamed')),
    );
    const now = nameOf(await readEntry(work, e.uuid), 'solo renamed');
    expect(now.nameUuid).toBe(solo.nameUuid);
    expect(await nameRow(solo.nameUuid)).toMatchObject({
      content: 'solo renamed',
    });
  });

  // Criterion 3: no admin requirement; a non-admin renames a shared name.
  it('a non-admin renames a name shared by another entry, another work or a creator, changing only this entry', async () => {
    const cases = ['same work', 'other work', 'creator'] as const;
    for (const sharedBy of cases) {
      const auth = await s.authority();
      const e = await makeEntry(work, auth, [
        main(`guarded ${sharedBy}`),
        alt(`guarded alt ${sharedBy}`),
      ]);
      const guarded = nameOf(e, `guarded ${sharedBy}`);
      let other: GlossaryEntry | undefined;
      let creator: string | undefined;
      if (sharedBy === 'creator') {
        creator = await s.creator({
          workUuid: otherWork,
          authorityUuid: auth,
          nameUuid: guarded.nameUuid,
        });
      } else {
        other = await makeEntry(
          sharedBy === 'same work' ? work : otherWork,
          auth,
          [main(`guarded ${sharedBy}`, { nameUuid: guarded.nameUuid })],
        );
      }
      const otherBefore = other
        ? await readEntry(other.workUuid, other.uuid)
        : undefined;

      const result = await save(
        translator,
        work,
        e,
        renamed(e, guarded.glossaryUuid, `renamed ${sharedBy}`),
      );
      expect({ sharedBy, success: result.success }).toEqual({
        sharedBy,
        success: true,
      });

      const after = await readEntry(work, e.uuid);
      const now = nameOf(after, `renamed ${sharedBy}`);
      expect(now.glossaryUuid).toBe(guarded.glossaryUuid);
      expect(now.nameUuid).not.toBe(guarded.nameUuid);
      expect(nameOf(after, `guarded alt ${sharedBy}`).nameUuid).toBe(
        nameOf(e, `guarded alt ${sharedBy}`).nameUuid,
      );
      // The other users of the old row stay on it, and its text is unchanged.
      expect(await nameRow(guarded.nameUuid)).toMatchObject({
        content: `guarded ${sharedBy}`,
      });
      if (other && otherBefore) {
        expect(await readEntry(other.workUuid, other.uuid)).toEqual(
          otherBefore,
        );
      }
      if (creator) {
        expect(
          (await select(db, 'creators', 'uuid', [creator]))[0],
        ).toMatchObject({ name_uuid: guarded.nameUuid });
      }
    }
  });

  it('a non-admin still edits an unshared name in place, and attests a shared one', async () => {
    const auth = await s.authority();
    const e = await makeEntry(work, auth, [
      main('translator own'),
      en('shared skt', { language: 'Sa-Ltn' }),
    ]);
    const own = nameOf(e, 'translator own');
    const skt = nameOf(e, 'shared skt');
    await makeEntry(otherWork, auth, [
      main('elsewhere root'),
      en('shared skt', { language: 'Sa-Ltn', nameUuid: skt.nameUuid }),
    ]);

    const first = succeeded(
      await save(
        translator,
        work,
        e,
        renamed(e, own.glossaryUuid, 'translator renamed'),
      ),
    );
    const mid = first.entries[0];
    expect(nameOf(mid, 'translator renamed').nameUuid).toBe(own.nameUuid);
    expect(await nameRow(own.nameUuid)).toMatchObject({
      content: 'translator renamed',
    });

    // Not a text change: the shared row's text is untouched.
    succeeded(
      await save(
        translator,
        work,
        mid,
        mid.names.map((n) =>
          n.glossaryUuid === skt.glossaryUuid
            ? { ...n, attestation: 'attestedSource' }
            : n,
        ),
      ),
    );
    const after = await readEntry(work, e.uuid);
    expect(nameOf(after, 'shared skt')).toMatchObject({
      nameUuid: skt.nameUuid,
      attestation: 'attestedSource',
    });
  });

  // Criterion 4: Toh 60's case (run as an admin; the role does not matter).
  it('renaming g.1 and g.2 of one work leaves the other works showing "Ābhāsvara"', async () => {
    const heaven = await s.authority();
    const deity = await s.authority();
    // g.1 and g.2 of one work, each on a names row other works' entries use.
    const g1 = await makeEntry(work, heaven, [main('Ābhāsvara')]);
    const g2 = await makeEntry(work, deity, [main('Ābhāsvara')]);
    const row1 = g1.names[0].nameUuid;
    const row2 = g2.names[0].nameUuid;
    const others = [
      await makeEntry(otherWork, heaven, [
        main('Ābhāsvara', { nameUuid: row1 }),
      ]),
      await makeEntry(thirdWork, heaven, [
        main('Ābhāsvara', { nameUuid: row1 }),
      ]),
      await makeEntry(otherWork, deity, [
        main('Ābhāsvara', { nameUuid: row2 }),
      ]),
      await makeEntry(thirdWork, deity, [
        main('Ābhāsvara', { nameUuid: row2 }),
      ]),
    ];

    succeeded(
      await save(
        admin,
        work,
        g1,
        renamed(g1, g1.names[0].glossaryUuid, 'Ābhāsvara (the heaven)'),
      ),
    );
    succeeded(
      await save(
        admin,
        work,
        g2,
        renamed(g2, g2.names[0].glossaryUuid, 'Ābhāsvara (the deity)'),
      ),
    );

    const mainOf = (e: GlossaryEntry) =>
      e.names.find((n) => n.termType === 'translationMain')?.content;
    expect(mainOf(await readEntry(work, g1.uuid))).toBe(
      'Ābhāsvara (the heaven)',
    );
    expect(mainOf(await readEntry(work, g2.uuid))).toBe(
      'Ābhāsvara (the deity)',
    );
    for (const other of others) {
      expect(mainOf(await readEntry(other.workUuid, other.uuid))).toBe(
        'Ābhāsvara',
      );
    }
    expect(await nameRow(row1)).toMatchObject({ content: 'Ābhāsvara' });
    expect(await nameRow(row2)).toMatchObject({ content: 'Ābhāsvara' });
  });
});
