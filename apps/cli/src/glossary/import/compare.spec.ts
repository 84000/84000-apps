import { compareRows } from './compare';
import type { StoredEntry, StoredName } from './entry-diff';
import type { ParsedRow, RowName } from './row';

let seq = 0;
const name = (
  language: string,
  content: string,
  extra: Partial<StoredName> = {},
): StoredName => ({
  glossaryUuid: `n${++seq}`,
  language,
  content,
  contentTransformed: null,
  termType: language === 'en' ? 'translationMain' : null,
  attestation: null,
  ...extra,
});

const entry = (
  uuid: string,
  names: StoredName[],
  definition: string | null = null,
  glossMode = 'match',
): StoredEntry => ({
  uuid,
  anchor: `g-${uuid}`,
  authorityUuid: `a-${uuid}`,
  definition,
  glossMode,
  names,
});

const MIND = entry(
  'mind',
  [
    name('en', 'mind'),
    name('Bo-Ltn', 'sems', {
      contentTransformed: 'སེམས།',
      attestation: 'attestedSource',
    }),
    name('Sa-Ltn', 'citta', { attestation: 'sourceUnspecified' }),
  ],
  '<p class="definition">The <i>mind</i>.</p>',
);
const DISCIPLE = entry('disciple', [
  name('en', 'Ānanda'),
  name('Bo-Ltn', 'kun dga’ bo'),
]);
const NAGA = entry('naga', [
  name('en', 'Ānanda the nāga'),
  name('Bo-Ltn', 'kun dga’ bo'),
]);
const STAFF = entry(
  'staff',
  [name('en', 'staff'), name('Bo-Ltn', '’khar ba')],
  null,
  'marked',
);
const UNLISTED = entry('unlisted', [name('en', 'body'), name('Bo-Ltn', 'lus')]);
const STORED = [MIND, DISCIPLE, NAGA, STAFF, UNLISTED];

const row = (
  n: number,
  english: string | null,
  names: RowName[],
  definition: string | null = null,
  problems: string[] = [],
): ParsedRow => ({
  row: n,
  english,
  names: english
    ? [
        { language: 'en', content: english, termType: 'translationMain' },
        ...names,
      ]
    : names,
  definition,
  problems,
  warnings: [],
});
const bo = (content: string, contentTransformed?: string): RowName => ({
  language: 'Bo-Ltn',
  content,
  ...(contentTransformed ? { contentTransformed } : {}),
});

describe('compareRows', () => {
  it('classifies rows as new, update, unchanged or flagged, and lists missing entries', () => {
    const result = compareRows(
      [
        row(2, 'mind', [bo('sems')], 'The mind.'),
        row(3, 'Ānanda', [bo("kun dga' bo")], 'A disciple.'),
        row(4, 'staff', [bo('’khar ba')]),
        row(5, 'king', [bo('rgyal po', 'རྒྱལ་པོ།')], 'A ruler.'),
      ],
      STORED,
    );
    expect(result.rows.map((r) => [r.row, r.status])).toEqual([
      [2, 'unchanged'],
      [3, 'update'],
      [4, 'unchanged'],
      [5, 'new'],
    ]);
    expect(result.summary).toEqual({
      rows: 4,
      flagged: 0,
      new: 1,
      update: 1,
      unchanged: 2,
      missing: 2,
    });
    expect(result.missing.map((m) => m.uuid)).toEqual(['naga', 'unlisted']);
    expect(result.rows[3].create).toEqual({
      names: [
        { language: 'en', content: 'king', termType: 'translationMain' },
        {
          language: 'Bo-Ltn',
          content: 'rgyal po',
          contentTransformed: 'རྒྱལ་པོ།',
        },
      ],
      definition: '<p>A ruler.</p>',
      definitionRend: 'incompatibleWithStandard',
    });
  });

  it('never proposes a row matching an entry as new, whatever else differs', () => {
    const result = compareRows(
      [
        row(2, 'thought', [
          bo('sems'),
          { language: 'Sa-Ltn', content: 'manas' },
        ]),
      ],
      STORED,
    );
    expect(result.rows[0].status).toBe('update');
    expect(result.rows[0].entry?.uuid).toBe('mind');
  });

  it('updates only the fields that differ, expecting the authority and their stored values', () => {
    const [r] = compareRows(
      [
        row(2, 'mind', [
          {
            language: 'Sa-Ltn',
            content: 'citta',
            attestation: 'attestedDictionary',
          },
          {
            language: 'en',
            content: 'heart',
            termType: 'translationAlternative',
          },
          bo('sems'),
        ]),
      ],
      STORED,
    ).rows;
    expect(r.changes).toEqual([
      'Sanskrit "citta" attestation sourceUnspecified → attestedDictionary',
      'add English "heart"',
    ]);
    expect(Object.keys(r.patch?.set ?? {})).toEqual(['names']);
    expect(r.patch?.expect).toEqual({
      authority: MIND.authorityUuid,
      names: MIND.names.map((n) => ({
        language: n.language,
        content: n.content,
        contentTransformed: n.contentTransformed,
        termType: n.termType,
        attestation: n.attestation,
      })),
    });
    expect(r.patch?.set.names).toEqual([
      { ...MIND.names[0] },
      { ...MIND.names[1] },
      { ...MIND.names[2], attestation: 'attestedDictionary' },
      { language: 'en', content: 'heart', termType: 'translationAlternative' },
    ]);
  });

  it('changes a definition only when its text differs, and keeps names the row leaves out', () => {
    const same = compareRows(
      [row(2, 'mind', [bo('sems')], 'The  mind.')],
      STORED,
    );
    expect(same.rows[0].status).toBe('unchanged');
    const [r] = compareRows(
      [row(2, 'mind', [bo('sems')], 'A & B.')],
      STORED,
    ).rows;
    expect(r.patch?.set).toEqual({ definition: '<p>A &amp; B.</p>' });
    expect(r.patch?.expect).toEqual({
      authority: MIND.authorityUuid,
      definition: MIND.definition,
    });
  });

  it('flags an update whose relink could not be refused, and writes no op for it', () => {
    const orphan = { ...MIND, authorityUuid: '' };
    const torn = {
      ...MIND,
      authorityUuid: 'other',
      authority: { uuid: 'a-mind', headword: null, definition: '' },
    };
    const update = [row(2, 'mind', [bo('sems')], 'A new definition.')];
    for (const [stored, reason] of [
      [
        orphan,
        'the entry has no authority in the snapshot, so a relink could not be refused: download it again',
      ],
      [
        torn,
        'the entry was relinked while the snapshot was taken: download it again',
      ],
    ] as const) {
      const [r] = compareRows(update, [stored]).rows;
      expect([r.status, r.reasons]).toEqual(['flagged', [reason]]);
      expect(r.patch).toBeUndefined();
      // with nothing to change there is no write to guard
      const [same] = compareRows([row(3, 'mind', [bo('sems')])], [stored]).rows;
      expect([same.status, same.reasons]).toEqual(['unchanged', []]);
    }
  });

  it('renames the main English and respells a name in place, never adding a second', () => {
    const [r] = compareRows(
      [
        row(2, 'the mind', [
          bo('sems'),
          { language: 'Sa-Ltn', content: 'cit-ta' },
        ]),
      ],
      STORED,
    ).rows;
    expect(r.changes).toEqual([
      'English "mind" → "the mind"',
      'Sanskrit "citta" → "cit-ta"',
    ]);
    expect(r.patch?.set.names?.map((n) => n.content)).toEqual([
      'the mind',
      'sems',
      'cit-ta',
    ]);
  });

  it('flags a row matching several entries, unless the English tells them apart', () => {
    const result = compareRows(
      [
        row(2, 'Ānanda the nāga', [bo('kun dga’ bo')]),
        row(3, 'Joy', [bo('kun dga’ bo')]),
      ],
      STORED,
    );
    expect(result.rows[0]).toMatchObject({
      status: 'unchanged',
      entry: { uuid: 'naga' },
    });
    expect(result.rows[1].status).toBe('flagged');
    expect(result.rows[1].reasons[0]).toMatch(
      /^matches 2 entries: g-disciple .*; g-naga /,
    );
  });

  it('flags a row whose English matches an entry but whose Tibetan does not', () => {
    const [r] = compareRows([row(2, 'mind', [bo('yid', 'ཡིད།')])], STORED).rows;
    expect(r.status).toBe('flagged');
    expect(r.reasons).toEqual([
      'its English matches g-mind (mind, sems), but not its Tibetan',
    ]);
  });

  it('flags rows matching the same entry, and new rows giving the same term', () => {
    const result = compareRows(
      [
        row(2, 'mind', [bo('sems')]),
        row(3, 'mind', [bo('sems')], 'Other.'),
        row(4, 'king', [bo('rgyal po', 'རྒྱལ་པོ།')]),
        row(5, 'King', [bo('rgyal po', 'རྒྱལ་པོ།')]),
      ],
      STORED,
    );
    expect(result.rows.map((r) => r.status)).toEqual([
      'flagged',
      'flagged',
      'flagged',
      'flagged',
    ]);
    expect(result.rows[1].patch).toBeUndefined();
    expect(result.rows[2].create).toBeUndefined();
    expect(result.rows[0].reasons).toEqual([
      'rows 2, 3 all match entry g-mind',
    ]);
    expect(result.rows[3].reasons).toEqual(['rows 4, 5 give the same term']);
  });

  it('flags problem rows with their reasons, and Wylie it cannot spell in script', () => {
    const result = compareRows(
      [
        row(2, null, [bo('lus')], null, ['no English']),
        row(3, 'king', [bo('Rgyal po')]),
        row(4, 'mind', [bo('sems'), bo('bha')]),
      ],
      STORED,
    );
    expect(result.rows.map((r) => [r.status, r.reasons])).toEqual([
      ['flagged', ['no English']],
      [
        'flagged',
        [
          'the Wylie "Rgyal po" can\'t be spelled in Tibetan script with certainty ("Rgyal" is not a syllable EWTS can spell): give its Tibetan',
        ],
      ],
      [
        'flagged',
        [
          'the Wylie "bha" can\'t be spelled in Tibetan script with certainty (The script reads back as "b+ha", not "bha"): give its Tibetan',
        ],
      ],
    ]);
  });

  it('spells the script of a new or respelled Wylie name the row gives without it', () => {
    const [created, updated] = compareRows(
      [
        row(3, 'king', [bo('rgyal po')]),
        row(4, 'mind', [bo('sems'), bo('yid')]),
      ],
      STORED,
    ).rows;
    expect(created.create?.names[1]).toEqual({
      language: 'Bo-Ltn',
      content: 'rgyal po',
      contentTransformed: 'རྒྱལ་པོ།',
    });
    expect(updated.status).toBe('update');
    expect(
      updated.patch?.set.names?.find((n) => n.content === 'yid'),
    ).toMatchObject({ contentTransformed: 'ཡིད།' });
  });

  it('gives a new entry without a definition its authority’s', () => {
    const [r] = compareRows(
      [row(2, 'king', [bo('rgyal po', 'རྒྱལ་པོ།')])],
      [],
    ).rows;
    expect(r.create?.definitionRend).toBe('overrideWithStandard');
    expect(r.create).not.toHaveProperty('definition');
  });

  it('never changes an updated entry’s matching mode or definition rend', () => {
    const marked = entry(
      'marked',
      [
        name('en', 'staff'),
        name('Bo-Ltn', 'dbyug pa', { contentTransformed: 'དབྱུག་པ།' }),
      ],
      '<p>A stick.</p>',
      'marked',
    );
    const stored = { ...marked, definitionRend: 'appendWithStandard' };
    const [r] = compareRows(
      [
        row(
          2,
          'rod',
          [
            bo('dbyug pa', 'དབྱུག་པ།'),
            {
              language: 'Sa-Ltn',
              content: 'daṇḍa',
              attestation: 'attestedSource',
            },
          ],
          'A long stick.',
        ),
      ],
      [stored],
    ).rows;
    expect(r.status).toBe('update');
    expect(Object.keys(r.patch?.set ?? {}).sort()).toEqual([
      'definition',
      'names',
    ]);
    // the rend is only guarded, never written
    expect(Object.keys(r.patch?.expect ?? {}).sort()).toEqual([
      'authority',
      'definition',
      'definitionRend',
      'names',
    ]);
  });

  it('does not write a definition to an entry that shows its authority’s', () => {
    const stored = {
      ...entry('staff', [
        name('en', 'staff'),
        name('Bo-Ltn', 'dbyug pa', { contentTransformed: 'དབྱུག་པ།' }),
      ]),
      definitionRend: 'overrideWithStandard',
    };
    const [r] = compareRows(
      [row(2, 'staff', [bo('dbyug pa', 'དབྱུག་པ།')], 'A stick.')],
      [stored],
    ).rows;
    expect(r.status).toBe('unchanged');
    expect(r.warnings).toEqual([]);
    expect(r.authorityDefinition).toBe(true);
  });

  it('warns when an update replaces a formatted definition with plain text', () => {
    const stored = entry(
      'staff',
      [
        name('en', 'staff'),
        name('Bo-Ltn', 'dbyug pa', { contentTransformed: 'དབྱུག་པ།' }),
      ],
      '<p>A <em>danda</em>.</p>',
    );
    const [r] = compareRows(
      [row(2, 'staff', [bo('dbyug pa', 'དབྱུག་པ།')], 'A long stick.')],
      [stored],
    ).rows;
    expect(r.status).toBe('update');
    expect(r.patch?.set.definition).toBe('<p>A long stick.</p>');
    expect(r.warnings).toEqual([
      'the stored definition has formatting the table\'s plain text replaces: "A danda." → "A long stick."',
    ]);
  });

  it('swaps the main English with a stored alternative instead of adding it again', () => {
    const stored = entry('mind', [
      name('en', 'thought'),
      name('en', 'mind', { termType: 'translationAlternative' }),
      name('Bo-Ltn', 'sems', { contentTransformed: 'སེམས།' }),
    ]);
    const [r] = compareRows(
      [
        row(2, 'mind', [
          {
            language: 'en',
            content: 'thought',
            termType: 'translationAlternative',
          },
          bo('sems', 'སེམས།'),
        ]),
      ],
      [stored],
    ).rows;
    expect(r.status).toBe('update');
    expect(
      r.patch?.set.names?.map((n) => [n.language, n.content, n.termType]),
    ).toEqual([
      ['en', 'mind', 'translationMain'],
      ['en', 'thought', 'translationAlternative'],
      ['Bo-Ltn', 'sems', null],
    ]);
  });

  it('tells Wylie letters apart by case', () => {
    const stored = entry('ta', [
      name('en', 'that'),
      name('Bo-Ltn', 'ta', { contentTransformed: 'ཏ།' }),
    ]);
    const [r] = compareRows([row(2, 'drum', [bo('Ta', 'ཊ།')])], [stored]).rows;
    expect(r.status).toBe('new');
  });

  it('matches a row by its script when its Wylie is spelled differently', () => {
    const stored = entry('king', [
      name('en', 'king'),
      name('Bo-Ltn', 'rgyal po', { contentTransformed: 'རྒྱལ་པོ།' }),
    ]);
    const [r] = compareRows(
      [row(2, 'king', [bo('rgyal-po', 'རྒྱལ་པོ།')])],
      [stored],
    ).rows;
    expect([r.status, r.entry?.uuid]).toEqual(['update', stored.uuid]);
  });

  it('demotes a main English stored without a term type when an alternative is promoted', () => {
    const stored = entry('mind', [
      name('en', 'thought', { termType: null }),
      name('en', 'mind', { termType: 'translationAlternative' }),
      name('Bo-Ltn', 'sems', { contentTransformed: 'སེམས།' }),
    ]);
    const [r] = compareRows(
      [row(2, 'mind', [bo('sems', 'སེམས།')])],
      [stored],
    ).rows;
    expect(
      r.patch?.set.names
        ?.filter((n) => n.language === 'en')
        .map((n) => [n.content, n.termType]),
    ).toEqual([
      ['mind', 'translationMain'],
      ['thought', 'translationAlternative'],
    ]);
  });

  it('guards a definition update by the stored rend, and flags a names update the entry cannot carry', () => {
    const stored = {
      ...entry(
        'staff',
        [
          name('en', 'staff'),
          name('Bo-Ltn', 'dbyug pa', { contentTransformed: 'དབྱུག་པ།' }),
        ],
        '<p>A stick.</p>',
      ),
      definitionRend: 'incompatibleWithStandard',
    };
    const [r] = compareRows(
      [row(2, 'staff', [bo('dbyug pa', 'དབྱུག་པ།')], 'A long stick.')],
      [stored],
    ).rows;
    expect(r.patch?.expect).toEqual({
      authority: stored.authorityUuid,
      definition: '<p>A stick.</p>',
      definitionRend: 'incompatibleWithStandard',
    });
    const legacy = {
      ...stored,
      names: [...stored.names, name('en', 'rod', { language: null })],
    };
    const [l] = compareRows(
      [row(3, 'staff', [bo('dbyug pa', 'དབྱུག་པ།'), bo('yid')])],
      [legacy],
    ).rows;
    expect(l.status).toBe('flagged');
    expect(l.reasons).toEqual([
      'the entry has a name with no language, which a names update cannot carry: fix it in the editor first',
    ]);
  });

  it('carries each matched entry’s matching mode', () => {
    const [r] = compareRows([row(2, 'staff', [bo('’khar ba')])], STORED).rows;
    expect(r.entry?.glossMode).toBe('marked');
  });
});
