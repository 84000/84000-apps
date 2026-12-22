import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run as eft } from '../../cli';

const call = (args: string[]) => {
  let stdout = '';
  let stderr = '';
  const status = eft(args, {
    stdout: (t) => (stdout += t),
    stderr: (t) => (stderr += t),
    now: () => 0,
  });
  return { status, stdout, stderr };
};

const WORK = 'w0000000-0000-4000-8000-000000000001';
const AUTH = 'a0000000-0000-4000-8000-00000000000a';
const ENTRY = 'e0000000-0000-4000-8000-000000000001';

let dir: string;
const at = (...p: string[]) => join(dir, ...p);
const json = (...p: string[]) => JSON.parse(readFileSync(at(...p), 'utf8'));

const snapshot = (manifest: object = {}) => {
  mkdirSync(at('snap', 'raw'), { recursive: true });
  writeFileSync(
    at('snap', 'manifest.json'),
    JSON.stringify({
      formatVersion: 3,
      source: 'draft',
      workUuid: WORK,
      tohs: ['toh1'],
      ...manifest,
    }),
  );
  writeFileSync(
    at('snap', 'raw', 'glossary.jsonl'),
    `${JSON.stringify({
      uuid: ENTRY,
      workUuid: WORK,
      authorityUuid: AUTH,
      definition: '<p>use standard</p>',
      definitionRend: 'overrideWithStandard',
      glossMode: 'match',
      names: [],
      anchor: 'g-e0000000',
      english: 'mind',
      authority: { uuid: AUTH, headword: 'citta', definition: '' },
      readerDefinition: '',
    })}\n`,
  );
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'glossary-check-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('eft glossary check', () => {
  it('refuses a published snapshot and writes nothing', () => {
    snapshot({ source: 'published' });
    const r = call(['glossary', 'check', at('snap'), at('out')]);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/check needs the work's draft snapshot/);
    expect(existsSync(at('out'))).toBe(false);
  });

  it('records the run for ops, and says candidates and contexts are missing', () => {
    snapshot();
    const r = call(['glossary', 'check', at('snap'), at('out')]);
    expect(r.status).toBe(0);
    expect(JSON.parse(r.stdout)).toMatchObject({
      out: at('out'),
      emptyDefinition: 1,
      candidatesIncluded: false,
    });
    expect(json('out', 'run.json')).toEqual({
      snapshot: at('snap'),
      workUuid: WORK,
      toh: 'toh1',
      tohs: ['toh1'],
      formatVersion: 3,
      glossaryHash: expect.stringMatching(/^[0-9a-f]{64}$/),
      candidatesIncluded: false,
      library: null,
      notes: [
        'Candidates skipped: no --library given.',
        'The snapshot has no annotations/glossary-instances.tsv: contexts are empty.',
      ],
    });
  });
});

describe('eft glossary ops', () => {
  const decide = (decisions: unknown) => {
    writeFileSync(at('decisions.json'), JSON.stringify(decisions));
    return call([
      'glossary',
      'ops',
      at('out'),
      at('decisions.json'),
      at('ops'),
    ]);
  };

  beforeEach(() => {
    snapshot();
    call(['glossary', 'check', at('snap'), at('out')]);
  });

  it('writes the approved fixes from the snapshot run.json names', () => {
    const r = decide([
      { uuid: ENTRY, action: 'apply', definition: '<p>The mind.</p>' },
    ]);
    expect(r.status).toBe(0);
    expect(JSON.parse(r.stdout).batches).toEqual([at('ops', 'ops-001.json')]);
    expect(json('ops', 'ops-001.json')).toEqual({
      workUuid: WORK,
      ops: [
        {
          op: 'patch-glossary-entry',
          uuid: ENTRY,
          set: { definition: '<p>The mind.</p>' },
          expect: { authority: AUTH, definition: '<p>use standard</p>' },
        },
      ],
    });
  });

  it("removes an earlier run's batches when every decision is a skip", () => {
    decide([{ uuid: ENTRY, action: 'apply', definitionRend: null }]);
    const r = decide([{ uuid: ENTRY, action: 'skip' }]);
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/no operations file written/);
    expect(readdirSync(at('ops'))).toEqual([]);
  });

  it('sizes batches by the entry the dry run reports, not the op alone', () => {
    const entries = [1, 2].map((n) => ({
      uuid: `e0000000-0000-4000-8000-00000000000${n}`,
      workUuid: WORK,
      authorityUuid: AUTH,
      definition: `<p>${'long '.repeat(400)}</p>`,
      definitionRend: 'overrideWithStandard',
      glossMode: 'match',
      names: [],
      // Reader fields are not in the dry run, so they don't count.
      authority: { uuid: AUTH, headword: 'h', definition: 'x'.repeat(9000) },
      readerDefinition: '',
    }));
    writeFileSync(
      at('snap', 'raw', 'glossary.jsonl'),
      entries.map((e) => `${JSON.stringify(e)}\n`).join(''),
    );
    call(['glossary', 'check', at('snap'), at('out')]);
    writeFileSync(
      at('decisions.json'),
      JSON.stringify(
        entries.map((e) => ({
          uuid: e.uuid,
          action: 'apply',
          definitionRend: 'incompatibleWithStandard',
        })),
      ),
    );
    const r = call([
      'glossary',
      'ops',
      at('out'),
      at('decisions.json'),
      at('ops'),
      '--max-chars',
      '20000',
    ]);
    expect(r.status).toBe(0);
    expect(JSON.parse(r.stdout)).toMatchObject({ oversized: [] });
    expect(JSON.parse(r.stdout).batches).toHaveLength(2);
  });

  it('refuses a snapshot whose glossary changed since the check', () => {
    writeFileSync(at('snap', 'raw', 'glossary.jsonl'), '');
    const r = decide([{ uuid: ENTRY, action: 'skip' }]);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/snapshot changed since the check/);
    expect(existsSync(at('ops'))).toBe(false);
  });

  it('writes nothing when a decision is unusable', () => {
    const r = decide([{ uuid: ENTRY, action: 'apply' }]);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(ENTRY);
    expect(existsSync(at('ops'))).toBe(false);
  });
});
