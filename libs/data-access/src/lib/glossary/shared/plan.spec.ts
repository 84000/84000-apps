import { checkSharedOps, planSharedEdits } from './plan';
import { usageKey, type SharedState } from './read';
import type { SharedAffected, SharedEditOp } from './types';

const AUTHORITY = '0b6f7a52-5f0d-4d4b-8d3a-6a1f2c3d4e01';
const NAME = '0b6f7a52-5f0d-4d4b-8d3a-6a1f2c3d4e02';
const TIBETAN = '0b6f7a52-5f0d-4d4b-8d3a-6a1f2c3d4e03';
const ENTRY_A = '0b6f7a52-5f0d-4d4b-8d3a-6a1f2c3d4ea1';
const ENTRY_B = '0b6f7a52-5f0d-4d4b-8d3a-6a1f2c3d4eb1';
const CREATOR = '0b6f7a52-5f0d-4d4b-8d3a-6a1f2c3d4ec1';

const used: SharedAffected = {
  entryCount: 2,
  creatorCount: 1,
  works: [
    {
      workUuid: 'w1',
      toh: 'toh1',
      title: 'One',
      entries: [{ uuid: ENTRY_A, name: 'mind' }],
      creators: [],
    },
    {
      workUuid: 'w2',
      toh: 'toh2',
      title: 'Two',
      entries: [{ uuid: ENTRY_B, name: 'mind' }],
      creators: [{ uuid: CREATOR, type: 'translator' }],
    },
  ],
};

const state = (): SharedState => ({
  authorities: new Map([
    [
      AUTHORITY,
      {
        uuid: AUTHORITY,
        headword: 'citta',
        headword_language: 'Sa-Ltn',
        definition: '<p>Old &amp; true.</p>',
      },
    ],
  ]),
  names: new Map([
    [
      NAME,
      {
        uuid: NAME,
        language: 'en',
        content: 'mind',
        content_transformed: null,
      },
    ],
    [
      TIBETAN,
      {
        uuid: TIBETAN,
        language: 'Bo-Ltn',
        content: 'sems',
        content_transformed: 'སེམས།',
      },
    ],
  ]),
  affected: new Map([
    [usageKey('authority', AUTHORITY), used],
    [usageKey('name', NAME), used],
    [usageKey('name', TIBETAN), { entryCount: 0, creatorCount: 0, works: [] }],
  ]),
});

const definitionOp = (over: Partial<SharedEditOp> = {}): SharedEditOp =>
  ({
    op: 'update-authority',
    uuid: AUTHORITY,
    set: { definition: '<p>New.</p>' },
    expect: { definition: '<p>Old &amp; true.</p>' },
    affected: used,
    ...over,
  }) as SharedEditOp;

describe('checkSharedOps', () => {
  it('accepts a dry run with no expect or affected', () => {
    expect(
      checkSharedOps(
        [{ op: 'update-name', uuid: NAME, set: { content: 'heart' } }],
        true,
      ),
    ).toBeNull();
  });

  it('refuses no ops, an unknown field and an empty required field', () => {
    expect(checkSharedOps([], true)).toMatchObject({ field: 'ops' });
    expect(
      checkSharedOps(
        [{ op: 'update-name', uuid: NAME, set: { headword: 'x' } as never }],
        true,
      ),
    ).toMatchObject({ reason: 'invalid', field: 'headword' });
    expect(
      checkSharedOps(
        [{ op: 'update-name', uuid: NAME, set: { content: ' ' } }],
        true,
      ),
    ).toMatchObject({ reason: 'invalid', field: 'content' });
  });

  it('refuses a row named twice', () => {
    expect(
      checkSharedOps(
        [definitionOp(), definitionOp({ uuid: AUTHORITY.toUpperCase() })],
        true,
      ),
    ).toMatchObject({ reason: 'invalid', field: 'uuid' });
  });

  it('needs expect for every field set, and affected, on a real call', () => {
    expect(checkSharedOps([definitionOp()], false)).toBeNull();
    expect(
      checkSharedOps(
        [
          definitionOp({
            set: { definition: 'x', headword: 'y' },
          } as Partial<SharedEditOp>),
        ],
        false,
      ),
    ).toMatchObject({ reason: 'invalid', field: 'headword' });
    expect(
      checkSharedOps([definitionOp({ affected: undefined })], false),
    ).toMatchObject({ reason: 'invalid', field: 'affected' });
  });

  it('refuses an affected list that is not a dry run list', () => {
    expect(
      checkSharedOps(
        [definitionOp({ affected: { works: 'all' } as never })],
        true,
      ),
    ).toMatchObject({ reason: 'invalid', field: 'affected' });
  });
});

describe('planSharedEdits', () => {
  it('plans the changed columns, guarded by every field read and who uses the row', () => {
    const planned = planSharedEdits([definitionOp()], state());
    expect(planned).toEqual({
      writes: true,
      plan: {
        p_authorities_update: [
          {
            uuid: AUTHORITY,
            set: { definition: '<p>New.</p>' },
            expected: {
              headword: 'citta',
              headword_language: 'Sa-Ltn',
              definition: '<p>Old &amp; true.</p>',
            },
            affected: { entries: [ENTRY_A, ENTRY_B], creators: [CREATOR] },
          },
        ],
        p_names_update: [],
      },
      reports: [
        {
          op: 'update-authority',
          uuid: AUTHORITY,
          before: {
            headword: 'citta',
            headwordLanguage: 'Sa-Ltn',
            definition: '<p>Old &amp; true.</p>',
          },
          after: {
            headword: 'citta',
            headwordLanguage: 'Sa-Ltn',
            definition: '<p>New.</p>',
          },
          affected: used,
        },
      ],
    });
  });

  it('writes nothing when set holds the stored values', () => {
    const planned = planSharedEdits(
      [
        {
          op: 'update-name',
          uuid: NAME,
          set: { content: 'mind' },
          expect: { content: 'mind' },
          affected: used,
        },
      ],
      state(),
    );
    expect(planned).toMatchObject({
      writes: false,
      plan: { p_authorities_update: [], p_names_update: [] },
    });
  });

  it('refuses a row that does not exist', () => {
    expect(
      planSharedEdits(
        [definitionOp({ uuid: '0b6f7a52-5f0d-4d4b-8d3a-6a1f2c3d4eff' })],
        state(),
      ),
    ).toMatchObject({ reason: 'not-found', field: 'uuid' });
  });

  it('refuses a stale expect, naming the field', () => {
    const failure = planSharedEdits(
      [definitionOp({ expect: { definition: '<p>Other.</p>' } })],
      state(),
    );
    expect(failure).toMatchObject({ reason: 'stale', field: 'definition' });
  });

  it('matches an expected definition as it would be written', () => {
    expect(
      planSharedEdits(
        [definitionOp({ expect: { definition: '<p>Old & true.</p>' } })],
        state(),
      ),
    ).toMatchObject({ writes: true });
  });

  it('refuses the whole call when a later op is stale', () => {
    const failure = planSharedEdits(
      [
        definitionOp(),
        {
          op: 'update-name',
          uuid: NAME,
          set: { content: 'heart' },
          expect: { content: 'spirit' },
          affected: used,
        },
      ],
      state(),
    );
    expect(failure).toMatchObject({ reason: 'stale', field: 'content' });
    expect(failure).not.toHaveProperty('plan');
  });

  it('names the users added and gone since the dry run', () => {
    const sent: SharedAffected = {
      ...used,
      works: [
        {
          ...used.works[0],
          entries: [
            { uuid: '0b6f7a52-5f0d-4d4b-8d3a-6a1f2c3d4e99', name: 'gone' },
          ],
        },
      ],
    };
    const failure = planSharedEdits(
      [definitionOp({ affected: sent })],
      state(),
    );
    expect(failure).toMatchObject({ reason: 'stale', field: 'affected' });
    const error = (failure as { error: string }).error;
    expect(error).toContain(
      `entry ${ENTRY_A} "mind" in toh1 (One) uses it now`,
    );
    expect(error).toContain(`entry ${ENTRY_B}`);
    expect(error).toContain(`creator ${CREATOR} in toh2 (Two) uses it now`);
    expect(error).toContain(
      'entry 0b6f7a52-5f0d-4d4b-8d3a-6a1f2c3d4e99 no longer uses it',
    );
  });

  it('needs Tibetan script when a Bo-Ltn name changes its text', () => {
    const op = (set: Record<string, string | null>): SharedEditOp => ({
      op: 'update-name',
      uuid: TIBETAN,
      set,
    });
    expect(planSharedEdits([op({ content: 'yid' })], state())).toMatchObject({
      reason: 'invalid',
      field: 'contentTransformed',
    });
    expect(
      planSharedEdits(
        [op({ content: 'yid', contentTransformed: 'ཡིད།' })],
        state(),
      ),
    ).toMatchObject({
      plan: {
        p_names_update: [
          { set: { content: 'yid', content_transformed: 'ཡིད།' } },
        ],
      },
    });
  });

  it('clears the Tibetan script of a name that leaves Bo-Ltn', () => {
    const planned = planSharedEdits(
      [
        {
          op: 'update-name',
          uuid: TIBETAN,
          set: { language: 'en', content: 'mind' },
        },
      ],
      state(),
    );
    expect(planned).toMatchObject({
      plan: {
        p_names_update: [
          {
            set: { language: 'en', content: 'mind', content_transformed: null },
          },
        ],
      },
    });
  });

  it('accepts the affected list as its uuids alone, and still compares them', () => {
    const uuids = { entries: [ENTRY_B, ENTRY_A], creators: [CREATOR] };
    expect(
      checkSharedOps([definitionOp({ affected: uuids })], false),
    ).toBeNull();
    expect(
      planSharedEdits([definitionOp({ affected: uuids })], state()),
    ).toMatchObject({ writes: true });
    expect(
      planSharedEdits(
        [definitionOp({ affected: { entries: [ENTRY_A] } })],
        state(),
      ),
    ).toMatchObject({ reason: 'stale', field: 'affected' });
    expect(
      planSharedEdits(
        [
          definitionOp({
            affected: {
              entries: [ENTRY_A, ENTRY_B],
              creators: [CREATOR, ENTRY_A],
            },
          }),
        ],
        state(),
      ),
    ).toMatchObject({
      reason: 'stale',
      error: expect.stringContaining(`creator ${ENTRY_A} no longer uses it`),
    });
  });

  it('drops the stored script when the text changes, and keeps it otherwise', () => {
    const scripted = state();
    scripted.names.set(NAME, {
      uuid: NAME,
      language: 'en',
      content: 'mind',
      content_transformed: 'legacy',
    });
    const op = (set: Record<string, string>): SharedEditOp => ({
      op: 'update-name',
      uuid: NAME,
      set,
    });
    expect(planSharedEdits([op({ content: 'heart' })], scripted)).toMatchObject(
      {
        plan: {
          p_names_update: [
            { set: { content: 'heart', content_transformed: null } },
          ],
        },
      },
    );
    expect(planSharedEdits([op({ language: 'en' })], scripted)).toMatchObject({
      writes: false,
    });
  });

  it('refuses Tibetan script on a name that is not Bo-Ltn', () => {
    expect(
      planSharedEdits(
        [
          {
            op: 'update-name',
            uuid: NAME,
            set: { contentTransformed: 'སེམས།' },
          },
        ],
        state(),
      ),
    ).toMatchObject({ reason: 'invalid', field: 'contentTransformed' });
  });
});
