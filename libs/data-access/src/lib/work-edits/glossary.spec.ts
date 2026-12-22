import { NO_CHANGES, saveGlossaryEntries } from '../glossary/entry/save';
import { readEntries } from '../glossary/entry/stored';
import type {
  AuthorityClassification,
  GlossaryEntry,
  GlossaryEntryName,
  GlossarySaveResult,
} from '../glossary/entry/types';
import type { DataClient } from '../types';
import { planGlossary } from './glossary';
import { matchGlossaryNames } from './glossary-names';
import type { GlossaryNameInput, GlossaryOp } from './types';

jest.mock('../glossary/entry/stored', () => ({
  ...jest.requireActual('../glossary/entry/stored'),
  readEntries: jest.fn(),
}));
jest.mock('../glossary/entry/save', () => ({
  ...jest.requireActual('../glossary/entry/save'),
  saveGlossaryEntries: jest.fn(),
}));

const W = '10000000-0000-4000-8000-000000000001';
const E = '20000000-0000-4000-8000-000000000001';
const A = '30000000-0000-4000-8000-000000000001';
const B = '30000000-0000-4000-8000-000000000002';
const r = (i: number) => `40000000-0000-4000-8000-00000000000${i}`;

const name = (
  glossaryUuid: string,
  language: string,
  content: string,
  o: Partial<GlossaryEntryName> = {},
): GlossaryEntryName => ({
  glossaryUuid,
  nameUuid: `n-${glossaryUuid}`,
  nameAuthorityUuid: 'a',
  language,
  content,
  contentTransformed: null,
  termType: null,
  attestation: null,
  ...o,
});

const entry: GlossaryEntry = {
  uuid: E,
  workUuid: 'w',
  authorityUuid: 'a',
  definition: null,
  definitionRend: null,
  glossMode: 'match',
  names: [
    name(E, 'en', 'mind', { termType: 'translationMain' }),
    name(r(1), 'Bo-Ltn', 'sems', {
      contentTransformed: 'སེམས',
      attestation: 'attestedSource',
    }),
    name(r(2), 'en', 'thought'),
    name(r(3), 'Sa-Ltn', 'citta'),
  ],
};

const rows = (list: ReturnType<typeof matchGlossaryNames>) =>
  list.map((n) => n.glossaryUuid);

describe('matchGlossaryNames', () => {
  it('matches the first name to the root, then by language and content, then by language', () => {
    const list = matchGlossaryNames(entry, [
      { language: 'en', content: 'heart' },
      { language: 'Sa-Ltn', content: 'cetas' },
      { language: 'en', content: 'thought' },
      { language: 'Bo-Ltn', content: 'sems' },
    ]);
    expect(rows(list)).toEqual([E, r(3), r(2), r(1)]);
  });

  it('keeps the stored values a matched name omits, and lets null clear them', () => {
    const [root, bo] = matchGlossaryNames(entry, [
      { language: 'en', content: 'mind' },
      { language: 'Bo-Ltn', content: 'sems', attestation: null },
    ]);
    expect(root).toMatchObject({ termType: 'translationMain' });
    expect(bo).toMatchObject({
      glossaryUuid: r(1),
      contentTransformed: 'སེམས',
      attestation: null,
    });
  });

  it('leaves unmatched names new, and honours a given row', () => {
    const list = matchGlossaryNames(entry, [
      { language: 'en', content: 'mind' },
      { glossaryUuid: r(3), language: 'Sa-Ltn', content: 'manas' },
      { language: 'zh', content: '心' },
      { language: 'Sa-Ltn', content: 'citta' },
    ]);
    expect(rows(list)).toEqual([E, r(3), undefined, undefined]);
    expect(list[2]).toMatchObject({
      contentTransformed: null,
      termType: null,
      attestation: null,
    });
  });

  it('drops the stored Tibetan script when the text changes', () => {
    const [, bo] = matchGlossaryNames(entry, [
      { language: 'en', content: 'mind' },
      { language: 'Bo-Ltn', content: 'sems pa' },
    ]);
    expect(bo).toMatchObject({ glossaryUuid: r(1), contentTransformed: null });
  });

  it('matches nothing for a new entry', () => {
    expect(
      rows(matchGlossaryNames(undefined, [{ language: 'en', content: 'x' }])),
    ).toEqual([undefined]);
  });

  it('passes on the existing names row a name links, on a new or matched name', () => {
    const [fresh] = matchGlossaryNames(undefined, [
      { language: 'en', content: 'x', nameUuid: r(7) },
    ]);
    expect(fresh).toMatchObject({ nameUuid: r(7), content: 'x' });
    expect(fresh.glossaryUuid).toBeUndefined();

    const [, bo] = matchGlossaryNames(entry, [
      { language: 'en', content: 'mind' },
      { language: 'Bo-Ltn', content: 'sems', nameUuid: r(8) },
    ]);
    expect(bo).toMatchObject({ glossaryUuid: r(1), nameUuid: r(8) });
  });

  it('adds no nameUuid to a name that links none', () => {
    const list = matchGlossaryNames(entry, [
      { language: 'en', content: 'mind' },
    ]);
    expect('nameUuid' in list[0]).toBe(false);
  });
});

describe('planGlossary', () => {
  const read = jest.mocked(readEntries);
  const save = jest.mocked(saveGlossaryEntries);
  const client = {} as DataClient;
  const stored: GlossaryEntry = { ...entry, workUuid: W, authorityUuid: A };
  const ok: GlossarySaveResult = {
    success: true,
    dryRun: true,
    entries: [],
    deleted: [],
    changes: NO_CHANGES,
  };

  beforeEach(() => {
    read.mockReset().mockResolvedValue({ ok: true, entries: [stored] });
    save.mockReset().mockResolvedValue(ok);
  });

  const plan = (...ops: GlossaryOp[]) =>
    planGlossary({ client, workUuid: W, ops });
  const savedArgs = () => save.mock.calls[0][0];
  const errorOf = (result: Awaited<ReturnType<typeof plan>>) =>
    result.ok ? undefined : result.error;

  it('refuses a patch whose set key has no expect value, before any read', async () => {
    const result = await plan({
      op: 'patch-glossary-entry',
      uuid: E,
      set: { definition: '<p>new</p>' },
      expect: { glossMode: 'match' },
    });
    expect(result).toMatchObject({ ok: false });
    expect(errorOf(result)).toMatch(/sets definition without an expect value/);
    expect(save).not.toHaveBeenCalled();
  });

  it('refuses a stale expect, naming the field and both values', async () => {
    const result = await plan({
      op: 'patch-glossary-entry',
      uuid: E,
      set: { definition: '<p>new</p>' },
      expect: { definition: '<p>old</p>' },
    });
    expect(errorOf(result)).toMatch(
      /^Nothing was saved: .*expected definition to be "<p>old<\/p>" but found null/,
    );
    expect(save).not.toHaveBeenCalled();
  });

  it('refuses a patch of an entry relinked since it was read, naming it', async () => {
    read.mockResolvedValue({
      ok: true,
      entries: [{ ...stored, authorityUuid: B }],
    });
    const result = await plan({
      op: 'patch-glossary-entry',
      uuid: E,
      set: { definition: '<p>new</p>' },
      expect: { authority: A, definition: null },
    });
    expect(errorOf(result)).toBe(
      `Nothing was saved: entry ${E}: expected authority to be "${A}" but found "${B}". Re-read before retrying.`,
    );
    expect(save).not.toHaveBeenCalled();
  });

  it('reads an unset glossMode expectation as match', async () => {
    const result = await plan({
      op: 'patch-glossary-entry',
      uuid: E,
      set: { glossMode: 'marked' },
      expect: { glossMode: null },
    });
    expect(result.ok).toBe(true);
  });

  it('refuses an entry named by two ops', async () => {
    const result = await plan(
      { op: 'delete-glossary-entry', uuid: E },
      {
        op: 'relink-glossary-entry',
        uuid: E,
        authority: B,
        expect: { authority: A },
      },
    );
    expect(errorOf(result)).toMatch(/named by more than one glossary op/);
    expect(read).not.toHaveBeenCalled();
  });

  it('carries every expect key into the save, not only the changed ones', async () => {
    await plan({
      op: 'patch-glossary-entry',
      uuid: E,
      set: { definition: '<p>new</p>' },
      expect: {
        definition: null,
        authority: A,
        names: stored.names.map(({ language, content }) => ({
          language: language as string,
          content,
        })),
      },
    });
    expect(savedArgs().saves).toEqual([
      {
        uuid: E,
        change: { definition: '<p>new</p>' },
        expect: { definition: null, authorityUuid: A, names: stored.names },
      },
    ]);
  });

  it('compares definitions as they will be stored', async () => {
    read.mockResolvedValue({
      ok: true,
      entries: [{ ...stored, definition: '<p>a &amp; b</p>' }],
    });
    const result = await plan({
      op: 'patch-glossary-entry',
      uuid: E,
      set: { definition: '<p>a & b</p>' },
      expect: { definition: '<p>a & b</p>' },
    });
    expect(result.ok).toBe(true);
    expect(result.changes.entries[0].action).toBe('unchanged');
  });

  it('accepts a definition expect copied verbatim from a non-canonical stored one', async () => {
    const raw = '<p>Old<!-- kept --></p>';
    read.mockResolvedValue({
      ok: true,
      entries: [{ ...stored, definition: raw }],
    });
    const result = await plan({
      op: 'delete-glossary-entry',
      uuid: E,
      expect: { definition: raw },
    });
    expect(result.ok).toBe(true);
  });

  it('keeps a non-canonical stored definition sent back verbatim, and matches its sanitized form', async () => {
    const raw = '<p>Old<!-- kept --></p>';
    read.mockResolvedValue({
      ok: true,
      entries: [{ ...stored, definition: raw }],
    });
    const result = await plan({
      op: 'patch-glossary-entry',
      uuid: E,
      set: { definition: raw },
      expect: { definition: '<p>Old</p>' },
    });
    expect(result.ok).toBe(true);
    expect(result.changes.entries[0].action).toBe('unchanged');
  });

  it('matches expected names one to one in any order', async () => {
    const twin = name(r(4), 'en', 'mind', { termType: 'translationMain' });
    const plain = name(r(5), 'en', 'mind');
    read.mockResolvedValue({
      ok: true,
      entries: [{ ...stored, names: [twin, plain] }],
    });
    const names = [
      { language: 'en', content: 'mind' },
      { language: 'en', content: 'mind', termType: 'translationMain' as const },
    ];
    const result = await plan({
      op: 'delete-glossary-entry',
      uuid: E,
      expect: { names },
    });
    expect(result.ok).toBe(true);
  });

  it('refuses a relink without expect rather than throwing', async () => {
    const result = await plan({
      op: 'relink-glossary-entry',
      uuid: E,
      authority: B,
    } as unknown as GlossaryOp);
    expect(errorOf(result)).toMatch(/needs expect\.authority/);
    expect(save).not.toHaveBeenCalled();
  });

  it('reads uuids given in uppercase as the stored ones', async () => {
    const ex = 'abcdef00-0000-4000-8000-00000000000a';
    const ax = 'abcdef00-0000-4000-8000-00000000000b';
    const bx = 'abcdef00-0000-4000-8000-00000000000c';
    read.mockResolvedValue({
      ok: true,
      entries: [{ ...stored, uuid: ex, authorityUuid: ax }],
    });
    const result = await plan({
      op: 'relink-glossary-entry',
      uuid: ex.toUpperCase(),
      authority: bx.toUpperCase(),
      expect: { authority: ax.toUpperCase() },
    });
    expect(result.ok).toBe(true);
    expect(read.mock.calls[0][2]).toEqual([ex]);
    expect(savedArgs().saves[0]).toMatchObject({
      uuid: ex,
      change: { authorityUuid: bx },
    });
  });

  it('links existing names rows in the save, read in lowercase', async () => {
    read.mockResolvedValue({ ok: true, entries: [] });
    const linked = 'abcdef00-0000-4000-8000-00000000000d';
    await plan({
      op: 'upsert-glossary-entry',
      entry: {
        authority: A,
        names: [
          { language: 'en', content: 'mind', termType: 'translationMain' },
          {
            language: 'Bo-Ltn',
            content: 'sems',
            contentTransformed: 'སེམས།',
            nameUuid: linked.toUpperCase(),
          },
        ],
      },
    });
    const [main, bo] = savedArgs().saves[0].change.names ?? [];
    expect('nameUuid' in main).toBe(false);
    expect(bo).toMatchObject({
      nameUuid: linked,
      content: 'sems',
      contentTransformed: 'སེམས།',
    });
  });

  describe('a name that gives nameUuid', () => {
    const N = '5000000a-0000-4000-8000-00000000000b';
    const linked: GlossaryEntry = {
      ...stored,
      names: stored.names.map((n) =>
        n.glossaryUuid === r(1)
          ? { ...n, nameUuid: N, nameAuthorityUuid: A }
          : n,
      ),
    };
    const bo = {
      language: 'Bo-Ltn',
      content: 'sems',
      contentTransformed: 'སེམས',
      nameUuid: N,
    };
    // Loosely typed so a spec can send what the types forbid.
    const namesWith = (name: Record<string, unknown>) => [
      { language: 'en', content: 'mind' },
      name as GlossaryNameInput,
      { language: 'en', content: 'thought' },
      { language: 'Sa-Ltn', content: 'citta' },
    ];
    const upsert = (
      name: Record<string, unknown>,
      authority = A,
    ): GlossaryOp => ({
      op: 'upsert-glossary-entry',
      entry: { uuid: E, authority, names: namesWith(name) },
    });

    beforeEach(() => {
      read.mockResolvedValue({ ok: true, entries: [linked] });
    });

    it.each([[''], ['   '], ['not-a-uuid'], [null], [7]])(
      'refuses %p as not a uuid, before any read',
      async (nameUuid) => {
        const result = await plan(upsert({ ...bo, nameUuid }));
        expect(errorOf(result)).toMatch(
          /^Nothing was saved: .* is not a uuid \(names\[1\]\.nameUuid\)$/,
        );
        expect(read).not.toHaveBeenCalled();
        expect(save).not.toHaveBeenCalled();
      },
    );

    it('refuses a malformed uuid in a patch', async () => {
      const result = await plan({
        op: 'patch-glossary-entry',
        uuid: E,
        set: { names: [{ language: 'en', content: 'mind', nameUuid: '' }] },
        expect: { names: [] },
      });
      expect(errorOf(result)).toMatch(/"" is not a uuid \(names\[0\]/);
    });

    it('reports the entry unchanged when the row it already uses is sent as stored', async () => {
      const result = await plan(upsert({ ...bo, nameUuid: N.toUpperCase() }));
      expect(result.ok && result.changes.entries[0].action).toBe('unchanged');
      expect(savedArgs().saves[0].change).toEqual({});
    });

    it('guards the stored names and authority when a link is kept, so a later rename or relink refuses the save', async () => {
      const op = upsert(bo) as Extract<GlossaryOp, { entry: unknown }>;
      await plan({ ...op, entry: { ...op.entry, definition: '<p>new</p>' } });
      const [saved] = savedArgs().saves;
      expect(Object.keys(saved.change)).toEqual(['definition']);
      expect(saved.expect).toEqual({
        definition: null,
        names: linked.names,
        authorityUuid: A,
      });
    });

    it('adds no names guard to an op that links none', async () => {
      await plan({
        op: 'upsert-glossary-entry',
        entry: {
          uuid: E,
          authority: A,
          definition: '<p>new</p>',
          names: namesWith({ language: 'Bo-Ltn', content: 'sems' }),
        },
      });
      expect(savedArgs().saves[0].expect).toEqual({ definition: null });
    });

    it.each([
      ['content', { content: 'sems pa' }],
      ['language', { language: 'Sa-Ltn', glossaryUuid: r(1) }],
      ['script', { contentTransformed: 'སེམས།' }],
      ['null script', { contentTransformed: null }],
      ['omitted script', { contentTransformed: undefined }],
    ])(
      'refuses the row it already uses with other %s',
      async (_what, differs) => {
        const result = await plan(upsert({ ...bo, ...differs }));
        expect(errorOf(result)).toBe(
          `Nothing was saved: entry ${E}: Name ${N} has other text (names[1].nameUuid)`,
        );
        expect(save).not.toHaveBeenCalled();
      },
    );

    it('refuses the row it already uses when the op changes the authority', async () => {
      const result = await plan(upsert(bo, B));
      expect(errorOf(result)).toBe(
        `Nothing was saved: entry ${E}: Name ${N} belongs to another authority (names[1].nameUuid)`,
      );
      expect(save).not.toHaveBeenCalled();
    });

    it('refuses other text in a patch, and lets entry-local values change', async () => {
      const patch = (name: Record<string, unknown>): GlossaryOp => ({
        op: 'patch-glossary-entry',
        uuid: E,
        set: { names: namesWith(name) },
        expect: {
          names: linked.names.map(({ language, content }) => ({
            language: language as string,
            content,
          })),
        },
      });
      expect(errorOf(await plan(patch({ ...bo, content: 'sems pa' })))).toMatch(
        /has other text \(names\[1\]\.nameUuid\)/,
      );
      expect(save).not.toHaveBeenCalled();

      const result = await plan(
        patch({ ...bo, attestation: 'attestedDictionary' }),
      );
      expect(result.ok).toBe(true);
      const [, saved] = savedArgs().saves[0].change.names ?? [];
      expect(saved).toMatchObject({
        glossaryUuid: r(1),
        nameUuid: N,
        attestation: 'attestedDictionary',
      });
    });

    it('leaves a link to another row for the save to check', async () => {
      const other = '50000000-0000-4000-8000-000000000002';
      const result = await plan(
        upsert({ ...bo, content: 'sems pa', nameUuid: other }),
      );
      expect(result.ok).toBe(true);
      const [, saved] = savedArgs().saves[0].change.names ?? [];
      expect(saved).toMatchObject({ glossaryUuid: r(1), nameUuid: other });
    });

    it('does not fill a linked name with the script of the row it replaces', async () => {
      const other = '50000000-0000-4000-8000-000000000002';
      await plan(
        upsert({ ...bo, contentTransformed: undefined, nameUuid: other }),
      );
      const [, saved] = savedArgs().saves[0].change.names ?? [];
      expect(saved.contentTransformed).toBeNull();
    });
  });

  describe('an added name the authority already has a row for', () => {
    const added = (script: string): GlossaryOp => ({
      op: 'upsert-glossary-entry',
      entry: {
        uuid: E,
        authority: A,
        names: [
          { language: 'en', content: 'mind' },
          { language: 'Bo-Ltn', content: 'yid', contentTransformed: script },
        ],
      },
    });
    const reused = name(r(9), 'Bo-Ltn', 'yid', { contentTransformed: 'ཡིད།' });

    beforeEach(() => {
      save.mockResolvedValue({
        ...ok,
        entries: [{ ...stored, names: [stored.names[0], reused] }],
      });
    });

    it('is refused when the row has other script than the one sent', async () => {
      const result = await plan(added('ཡིད'));
      expect(errorOf(result)).toBe(
        `Nothing was saved: entry ${E}: Name ${reused.nameUuid} has this text with the script ཡིད།; send that, or link the row with nameUuid (names[1].contentTransformed)`,
      );
      expect(save).toHaveBeenCalledTimes(1);
      expect(savedArgs().dryRun).toBe(true);
    });

    it('is planned when the script is the row’s', async () => {
      expect((await plan(added('ཡིད།'))).ok).toBe(true);
    });
  });

  it('derives the same entry and authority uuids on a re-run', async () => {
    read.mockResolvedValue({ ok: true, entries: [] });
    const op: GlossaryOp = {
      op: 'upsert-glossary-entry',
      entry: {
        authority: {
          new: {
            headword: 'citta',
            headwordLanguage: 'Sa-Ltn',
            classification: 'term',
          },
        },
        names: [{ language: 'en', content: 'mind' }],
      },
    };
    await plan(op);
    await plan(op);
    const [first, second] = save.mock.calls.map(([args]) => args);
    expect(first.saves[0].uuid).toBe(second.saves[0].uuid);
    expect(first.authorities).toEqual(second.authorities);
    expect(first.saves[0].change.authorityUuid).toBe(
      first.authorities?.[0].uuid,
    );
  });

  it('reports each entry its own copied and moved names rows, and a delete with no after', async () => {
    const F = '20000000-0000-4000-8000-000000000002';
    const G = '20000000-0000-4000-8000-000000000003';
    const other: GlossaryEntry = { ...stored, uuid: F, names: [] };
    const third: GlossaryEntry = { ...stored, uuid: G, names: [] };
    read.mockResolvedValue({ ok: true, entries: [stored, other, third] });
    const row = (
      entryUuid: string,
      nameUuid: string,
      action: 'copied' | 'moved',
    ) => ({ entryUuid, nameUuid, language: 'en', content: nameUuid, action });
    save.mockResolvedValue({
      ...ok,
      // The deleted entry is listed too, so only the delete branch nulls it.
      entries: [
        { ...stored, authorityUuid: B },
        other,
        { ...third, authorityUuid: B },
      ],
      deleted: [F],
      nameRows: [
        row(E, 'n-moved', 'moved'),
        row(E, 'n-copied', 'copied'),
        row(G, 'n-other', 'copied'),
      ],
    });
    const result = await plan(
      {
        op: 'relink-glossary-entry',
        uuid: E,
        authority: B,
        expect: { authority: A },
      },
      { op: 'delete-glossary-entry', uuid: F },
      {
        op: 'relink-glossary-entry',
        uuid: G,
        authority: B,
        expect: { authority: A },
      },
    );
    const [relinked, deleted, relinkedThird] = result.changes.entries;
    const text = (nameUuid: string) => ({
      nameUuid,
      language: 'en',
      content: nameUuid,
    });
    expect(relinked).toMatchObject({
      action: 'update',
      after: { authorityUuid: B },
      movedNames: [text('n-moved')],
      copiedNames: [text('n-copied')],
    });
    expect(deleted).toMatchObject({
      action: 'delete',
      before: other,
      after: null,
      movedNames: [],
      copiedNames: [],
    });
    expect(relinkedThird).toMatchObject({
      action: 'update',
      after: { uuid: G, authorityUuid: B },
      movedNames: [],
      copiedNames: [text('n-other')],
    });
  });

  it('refuses one new authority given twice with different values', async () => {
    read.mockResolvedValue({ ok: true, entries: [] });
    const U = '60000000-0000-4000-8000-000000000001';
    const upsert = (
      content: string,
      headword: string,
      classification: AuthorityClassification = 'person',
    ): GlossaryOp => ({
      op: 'upsert-glossary-entry',
      entry: {
        authority: {
          new: {
            uuid: U,
            headword,
            headwordLanguage: 'Sa-Ltn',
            classification,
          },
        },
        names: [{ language: 'en', content }],
      },
    });
    const result = await plan(upsert('one', 'a'), upsert('two', 'b'));
    expect(errorOf(result)).toMatch(/given twice with different values/);
    const classified = await plan(
      upsert('one', 'a'),
      upsert('two', 'a', 'place'),
    );
    expect(errorOf(classified)).toMatch(/given twice with different values/);
    expect(save).not.toHaveBeenCalled();
  });

  it('creates one new authority shared by two ops with the same classification', async () => {
    read.mockResolvedValue({ ok: true, entries: [] });
    const U = '60000000-0000-4000-8000-000000000002';
    const upsert = (content: string): GlossaryOp => ({
      op: 'upsert-glossary-entry',
      entry: {
        authority: {
          new: {
            uuid: U,
            headword: 'a',
            headwordLanguage: 'Sa-Ltn',
            classification: 'place',
          },
        },
        names: [{ language: 'en', content }],
      },
    });
    await plan(upsert('one'), upsert('two'));
    expect(savedArgs().authorities).toEqual([
      {
        uuid: U,
        headword: 'a',
        headwordLanguage: 'Sa-Ltn',
        definition: null,
        classification: 'place',
      },
    ]);
  });
});
