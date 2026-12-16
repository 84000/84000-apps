/**
 * @jest-environment node
 */
/**
 * The review tools served as the studio serves them, over real data-access
 * storage code and an in-memory storage client; only permissions are stubbed.
 */
import {
  hasPermission,
  type UserPermission,
} from '@eightyfourthousand/data-access';
import type { GlossaryInstanceReview } from '@eightyfourthousand/data-access/ops';
import { createMcpHandler } from '../../server';
import { FakeStorage } from '../sessions/session-history.fake-storage';
import { createGlossaryInstanceReviewTools } from '.';

jest.mock('@eightyfourthousand/data-access', () => ({
  ...jest.requireActual('@eightyfourthousand/data-access'),
  hasPermission: jest.fn(),
}));

const LIVE = 'toh60/glossary-instances/toh60_glossary-instances.json';
const REVISIONS = `archive/${LIVE}/revisions/`;

const row = (n: number, entry: string) => ({
  id: `p1:${n}:${n + 4}:${entry}`,
  passage: 'p1',
  label: '1.1',
  type: 'translation',
  start: n,
  end: n + 4,
  text: `secret-text-${n}`,
  context: `secret-context-${n}`,
  entry,
  annotation: n === 0 ? 'a1' : null,
  flags: n === 0 ? ['shared-span'] : [],
});

const seed = (): GlossaryInstanceReview =>
  ({
    formatVersion: 1,
    work: { uuid: 'w1', toh: 'toh60' },
    revision: 3,
    entries: [
      {
        uuid: 'e1',
        english: 'Mind',
        alternatives: [],
        tibetan: [{ wylie: 'sems', script: null }],
        mode: 'match',
        status: null,
      },
      {
        uuid: 'e2',
        english: 'Body',
        alternatives: [],
        tibetan: [],
        mode: 'match',
        status: 'done',
      },
      {
        uuid: 'e3',
        english: 'Speech',
        alternatives: [],
        tibetan: [],
        mode: 'marked',
        status: null,
      },
    ],
    rows: [
      { ...row(0, 'e1'), decision: { action: 'keep' }, note: 'checked' },
      row(10, 'e1'),
      row(20, 'e2'),
    ],
  }) as GlossaryInstanceReview;

let storage: FakeStorage;
let granted: Set<UserPermission>;

const handler = () =>
  createMcpHandler({
    tools: createGlossaryInstanceReviewTools(storage.client, 'user-1'),
  });

async function rpc(body: unknown): Promise<Record<string, unknown>> {
  const res = await handler().POST(
    new Request('http://localhost/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify(body),
    }),
  );
  const text = await res.text();
  const data = text.split('\n').find((l) => l.startsWith('data: '));
  return JSON.parse(data ? data.slice(6) : text);
}

type CallResult = {
  isError?: boolean;
  content: { type: string; text: string }[];
};

const call = async (name: string, args: Record<string, unknown>) => {
  const response = await rpc({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name, arguments: args },
  });
  const result = response.result as CallResult;
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(result.content[0].text);
  } catch {
    // A schema refusal is plain text.
  }
  return { result, json };
};

const stored = () => JSON.parse(storage.get(LIVE) as string);

beforeEach(() => {
  storage = new FakeStorage();
  storage.put(LIVE, JSON.stringify(seed()));
  granted = new Set(['editor.read', 'editor.edit'] as UserPermission[]);
  jest
    .mocked(hasPermission)
    .mockImplementation(async ({ permission }) => granted.has(permission));
});

describe('tools/list', () => {
  it('shows open and suggest to the model and keeps read and save for the app', async () => {
    const listed = await rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    const tools = (
      listed.result as {
        tools: {
          name: string;
          inputSchema: Record<string, unknown>;
          _meta?: { ui?: { visibility?: string[]; resourceUri?: string } };
        }[];
      }
    ).tools;
    const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
    expect(
      byName['read-glossary-instance-review']._meta?.ui?.visibility,
    ).toEqual(['app']);
    expect(
      byName['save-glossary-instance-review']._meta?.ui?.visibility,
    ).toEqual(['app']);
    expect(
      byName['open-glossary-instance-review']._meta?.ui?.visibility,
    ).toEqual(['model', 'app']);
    expect(byName['suggest-glossary-instances']._meta).toBeUndefined();

    const schema = JSON.stringify(
      byName['suggest-glossary-instances'].inputSchema,
    );
    expect(schema).not.toMatch(/decision|note/);
    expect(
      byName['suggest-glossary-instances'].inputSchema['additionalProperties'],
    ).toBe(false);
  });
});

describe('open-glossary-instance-review', () => {
  it('returns counts as numbers and no row text', async () => {
    const { result, json } = await call('open-glossary-instance-review', {
      toh: 'Toh 60',
    });
    expect(result.isError).toBeUndefined();
    expect(json['revision']).toBe(3);
    expect(json['counts']).toMatchObject({
      rows: 3,
      entries: 3,
      decided: 1,
      undecided: 2,
      decisions: { keep: 1, remove: 0, move: 0 },
      views: {
        'Shared span': 1,
        'Entries with no instances': 1,
        'Not yet decided': 2,
      },
    });
    expect(result.content[0].text).not.toMatch(/secret|checked/);
  });

  it('says when the work has no review', async () => {
    storage.files.delete(LIVE);
    const { result, json } = await call('open-glossary-instance-review', {
      toh: 'toh60',
    });
    expect(result.isError).toBe(true);
    expect(json['reason']).toBe('missing');
  });
});

describe('read and save', () => {
  it('saves at the current revision and returns the next', async () => {
    const { json: read } = await call('read-glossary-instance-review', {
      toh: 'toh60',
    });
    const document = read['document'] as GlossaryInstanceReview;
    document.rows[1].decision = { action: 'remove' };

    const { result, json } = await call('save-glossary-instance-review', {
      toh: 'toh60',
      revision: 3,
      document,
    });
    expect(result.isError).toBeUndefined();
    expect(json['revision']).toBe(4);

    const { json: again } = await call('read-glossary-instance-review', {
      toh: 'toh60',
    });
    expect(again['document']).toEqual({ ...document, revision: 4 });
  });

  it('refuses a second save naming the same revision', async () => {
    const first = { ...seed(), rows: seed().rows.slice(0, 1) };
    await call('save-glossary-instance-review', {
      toh: 'toh60',
      revision: 3,
      document: first,
    });
    const { result, json } = await call('save-glossary-instance-review', {
      toh: 'toh60',
      revision: 3,
      document: seed(),
    });
    expect(result.isError).toBe(true);
    expect(json).toMatchObject({ reason: 'conflict', revision: 4 });
    expect(stored().rows).toHaveLength(1);
  });

  it('refuses a save without editor.edit and stores nothing', async () => {
    granted.delete('editor.edit');
    const before = JSON.stringify([...storage.files]);
    const { result, json } = await call('save-glossary-instance-review', {
      toh: 'toh60',
      revision: 3,
      document: seed(),
    });
    expect(result.isError).toBe(true);
    expect(json['reason']).toBe('forbidden');
    expect(JSON.stringify([...storage.files])).toBe(before);

    const read = await call('read-glossary-instance-review', { toh: 'toh60' });
    expect(read.result.isError).toBeUndefined();
  });

  it('refuses a document that is not a review', async () => {
    const bad = { ...seed(), rows: [{ ...row(0, 'e1'), flags: ['odd'] }] };
    const { json } = await call('save-glossary-instance-review', {
      toh: 'toh60',
      revision: 3,
      document: bad,
    });
    expect(json['reason']).toBe('invalid');
    expect(stored().revision).toBe(3);
  });

  it("refuses another work's document", async () => {
    const other = { ...seed(), work: { uuid: 'w2', toh: 'toh61' } };
    const { json } = await call('save-glossary-instance-review', {
      toh: 'toh60',
      revision: 3,
      document: other,
    });
    expect(json['reason']).toBe('invalid');
  });

  it('keeps the document eft wrote before the first save replaces it', async () => {
    await call('save-glossary-instance-review', {
      toh: 'toh60',
      revision: 3,
      document: seed(),
    });
    const archived = storage
      .paths(`archive/${LIVE}/`)
      .filter((p) => !p.startsWith(REVISIONS));
    expect(archived).toHaveLength(1);
    expect(JSON.parse(storage.get(archived[0]) as string).revision).toBe(3);
    expect(storage.paths(REVISIONS)).toHaveLength(1);
  });

  it('completes a save that claimed its revision but never landed', async () => {
    await call('save-glossary-instance-review', {
      toh: 'toh60',
      revision: 3,
      document: seed(),
    });
    // Put back revision 3 as if the save had stopped after its claim.
    const landed = storage.get(LIVE) as string;
    storage.put(LIVE, JSON.stringify(seed()));
    const { json } = await call('save-glossary-instance-review', {
      toh: 'toh60',
      revision: 3,
      document: seed(),
    });
    expect(json).toMatchObject({ reason: 'conflict', revision: 4 });
    expect(storage.get(LIVE)).toBe(landed);
  });

  it('restores a later revision its own late write would roll back', async () => {
    const save = () =>
      call('save-glossary-instance-review', {
        toh: 'toh60',
        revision: 3,
        document: seed(),
      });
    await save();
    const fourth = storage.get(LIVE) as string;
    // Another save claimed revision 5 from this content while this one was
    // still writing it.
    storage = new FakeStorage();
    storage.put(LIVE, JSON.stringify(seed()));
    const fifth = JSON.stringify({ ...JSON.parse(fourth), revision: 5 });
    storage.put(`${REVISIONS}000000005-${await hash8(fourth)}.json`, fifth);
    const { json } = await save();
    expect(json).toMatchObject({ revision: 4 });
    expect(storage.get(LIVE)).toBe(fifth);
  });

  it('completes a first save that claimed but never landed', async () => {
    storage = new FakeStorage();
    const first = JSON.stringify({ ...seed(), revision: 1 });
    storage.put(`${REVISIONS}000000001-${await hash8('')}.json`, first);
    const { json } = await call('save-glossary-instance-review', {
      toh: 'toh60',
      revision: 0,
      document: seed(),
    });
    expect(json).toMatchObject({ reason: 'conflict', revision: 1 });
    expect(storage.get(LIVE)).toBe(first);
  });
});

/** The claim key's hash of the content a revision replaced. */
async function hash8(text: string) {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(text),
  );
  return [...new Uint8Array(digest).slice(0, 8)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

describe('suggest-glossary-instances', () => {
  it('sets suggestions and leaves decisions and notes as they were', async () => {
    const { result, json } = await call('suggest-glossary-instances', {
      toh: 'toh60',
      revision: 3,
      suggestions: [
        { id: 'p1:0:4:e1', action: 'remove', reason: 'common word' },
        { id: 'p1:10:14:e1', action: 'move', entry: 'e2', reason: 'body' },
      ],
    });
    expect(result.isError).toBeUndefined();
    expect(json['revision']).toBe(4);
    const rows = stored().rows;
    expect(rows[0]).toMatchObject({
      suggestion: { action: 'remove', reason: 'common word' },
      decision: { action: 'keep' },
      note: 'checked',
    });
    expect(rows[1].suggestion).toEqual({
      action: 'move',
      entry: 'e2',
      reason: 'body',
    });
    expect(rows[1].decision).toBeUndefined();
    expect(rows[2].suggestion).toBeUndefined();
  });

  it.each([
    [
      'a decision on a suggestion',
      {
        suggestions: [
          {
            id: 'p1:10:14:e1',
            action: 'keep',
            reason: 'x',
            decision: { action: 'keep' },
          },
        ],
      },
    ],
    [
      'a note on a suggestion',
      {
        suggestions: [
          { id: 'p1:10:14:e1', action: 'keep', reason: 'x', note: 'n' },
        ],
      },
    ],
    [
      'a decision beside the suggestions',
      {
        suggestions: [{ id: 'p1:10:14:e1', action: 'keep', reason: 'x' }],
        decision: { action: 'keep' },
      },
    ],
    [
      'a note beside the suggestions',
      {
        suggestions: [{ id: 'p1:10:14:e1', action: 'keep', reason: 'x' }],
        note: 'n',
      },
    ],
    [
      'an unknown row',
      { suggestions: [{ id: 'nope', action: 'keep', reason: 'x' }] },
    ],
    [
      'a move with no entry',
      { suggestions: [{ id: 'p1:10:14:e1', action: 'move', reason: 'x' }] },
    ],
  ])('refuses %s and stores nothing', async (_, args) => {
    const before = JSON.stringify([...storage.files]);
    const { result } = await call('suggest-glossary-instances', {
      toh: 'toh60',
      ...args,
    });
    expect(result.isError).toBe(true);
    expect(JSON.stringify([...storage.files])).toBe(before);
  });

  it('refuses a stale revision', async () => {
    const { json } = await call('suggest-glossary-instances', {
      toh: 'toh60',
      revision: 2,
      suggestions: [{ id: 'p1:10:14:e1', action: 'keep', reason: 'x' }],
    });
    expect(json).toMatchObject({ reason: 'conflict', revision: 3 });
  });
});
