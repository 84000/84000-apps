import { applyWorkEdits } from './apply-work-edits';
import {
  OTHER_WORK,
  WORK,
  createFakeClient,
  editWorld,
  snapshot,
  type Tables,
} from './apply-work-edits.acceptance-fixture';

const ROOT = 'aaaaaaaa-0000-4000-8000-000000000001';
const ALT = 'aaaaaaaa-0000-4000-8000-000000000002';
const ALONE = 'aaaaaaaa-0000-4000-8000-000000000003';
const FOREIGN = 'bbbbbbbb-0000-4000-8000-000000000001';
const UNKNOWN = 'cccccccc-0000-4000-8000-000000000001';

const world = (): Tables => ({
  ...editWorld(),
  glossaries: [
    { uuid: ROOT, work_uuid: WORK, termType: 'translationMain' },
    { uuid: ALT, work_uuid: WORK, termType: 'translationAlternative' },
    { uuid: ALONE, work_uuid: WORK, termType: 'translationMain' },
    { uuid: FOREIGN, work_uuid: OTHER_WORK, termType: 'translationMain' },
  ],
  glossary_edges: [
    { parent_uuid: ROOT, child_uuid: ROOT },
    { parent_uuid: ROOT, child_uuid: ALT },
  ],
});

const link = (glossary: string, extra: Record<string, unknown> = {}) => ({
  op: 'add-annotation',
  passageUuid: 'p1',
  kind: 'glossary-instance',
  start: 9,
  end: 13,
  text: 'lord',
  data: { glossary, ...extra },
});

const run = async (tables: Tables, ops: unknown[], dryRun = false) => {
  const { client } = createFakeClient(tables);
  return applyWorkEdits({ client, workUuid: WORK, ops: ops as never, dryRun });
};

const cited = (tables: Tables) =>
  tables.passage_annotations
    .filter((a) => a.type === 'glossary-instance')
    .map((a) => (a.content as { uuid?: string }[])[0]?.uuid);

const passages = (result: Awaited<ReturnType<typeof run>>) =>
  result.groups.find((g) => g.group === 'passages');

describe('glossary instances cite their entry root', () => {
  it('writes a child row as its root, with a warning', async () => {
    const tables = world();
    const result = await run(tables, [link(ALT)]);
    expect(result.success).toBe(true);
    expect(cited(tables)).toEqual([ROOT]);
    const messages = passages(result)?.warnings.map((w) => w.message);
    expect(messages).toEqual([expect.stringContaining(ALT)]);
    expect(messages?.[0]).toContain(ROOT);
    expect(messages?.[0]).toContain('p1');
  });

  it('shows the root in a dry run and writes nothing', async () => {
    const tables = world();
    const before = snapshot(tables);
    const result = await run(tables, [link(ALT)], true);
    const change = passages(result)?.changes;
    expect(
      change && 'passages' in change && change.passages[0].added?.[0],
    ).toMatchObject({ data: { glossary: ROOT } });
    expect(snapshot(tables)).toEqual(before);
  });

  it('keeps a root, in any case, and a standalone row, with no warning', async () => {
    const tables = world();
    const result = await run(tables, [
      link(ROOT.toUpperCase()),
      { ...link(ALONE), start: 0, end: 4, text: 'Then' },
    ]);
    expect(result.success).toBe(true);
    expect(cited(tables).sort()).toEqual([ROOT, ALONE].sort());
    expect(passages(result)?.warnings).toEqual([]);
  });

  it('passes other data keys through unchecked', async () => {
    const tables = world();
    await run(tables, [link(ALT, { authority: 'not-checked' })]);
    expect(cited(tables)).toEqual([ROOT]);
  });

  it('resolves instances sent inside upsert-passage', async () => {
    const tables = world();
    const result = await run(tables, [
      {
        op: 'upsert-passage',
        passage: { label: '9', type: 'translation', content: 'The lord.' },
        annotations: [
          {
            kind: 'glossary-instance',
            start: 4,
            end: 8,
            data: { glossary: ALT },
          },
        ],
      },
    ]);
    expect(result.success).toBe(true);
    expect(cited(tables)).toEqual([ROOT]);
    expect(passages(result)?.warnings[0].message).toContain('9');
  });

  it.each([
    ['an unknown uuid', UNKNOWN],
    ["another work's row", FOREIGN],
    ['a string that is not a uuid', 'convention'],
  ])(
    'refuses %s, naming it and the passage, and writes nothing',
    async (_, uuid) => {
      const tables = world();
      const before = snapshot(tables);
      const result = await run(tables, [
        {
          op: 'delete-text',
          passageUuid: 'p2',
          start: 0,
          end: 4,
          text: 'The ',
        },
        link(uuid),
      ]);
      expect(result.success).toBe(false);
      expect(result.error).toMatch(/^Nothing was saved/);
      expect(result.error).toContain(uuid);
      expect(result.error).toContain('p1');
      expect(snapshot(tables)).toEqual(before);
    },
  );
});
