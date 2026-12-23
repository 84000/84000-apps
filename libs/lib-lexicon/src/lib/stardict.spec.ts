import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readStarDict } from './stardict';
import { writeStarDict, type Fixture } from './stardict-fixture';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'stardict-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const read = (fixture: Fixture) =>
  readStarDict(writeStarDict(dir, 'words', fixture));

const entries: Fixture['entries'] = [
  ['ka', 'first'],
  ['ka', '\ufeffsecond\nline'],
  ['kha', ''],
];

describe('readStarDict', () => {
  it.each([false, true])('reads every entry (compressed: %s)', (compressed) => {
    const bundle = read({ entries, keys: [['ga', 1]], compressed });
    expect(bundle.entries).toEqual(
      entries.map(([headword, definition]) => ({
        headword,
        definition,
        type: 'm',
      })),
    );
    expect(bundle.keys).toEqual([{ key: 'ga', entry: 1 }]);
    expect(Object.keys(bundle.checksums).sort()).toEqual([
      compressed ? 'words.dict.dz' : 'words.dict',
      'words.idx',
      'words.ifo',
      'words.syn',
    ]);
  });

  it('leaves out type bytes and trailing NULs without sametypesequence', () => {
    expect(read({ entries, type: null }).entries[0]).toEqual({
      headword: 'ka',
      definition: 'first',
      type: 'h',
    });
  });

  it.each<[string, Partial<Fixture>]>([
    ['wordcount', { header: { wordcount: 4 } }],
    ['idxfilesize', { header: { idxfilesize: 1 } }],
    ['synwordcount', { keys: [['ga', 0]], header: { synwordcount: 2 } }],
    ['names entry 9', { keys: [['ga', 9]] }],
    ['sametypesequence', { type: 'x' }],
    ['64-bit', { header: { idxoffsetbits: 64 } }],
    ['not valid UTF-8', { entries: [['ka', Buffer.from([0xc3, 0x28])]] }],
    ['not valid UTF-8', { entries: [[Buffer.from([0xff]), 'x']] }],
    ['more than one field', { entries: [['ka', 'one\0two']] }],
  ])('fails on a bad bundle: %s', (message, change) => {
    expect(() => read({ entries, ...change })).toThrow(message);
  });

  it('fails on an entry that points outside the .dict', () => {
    const ifo = writeStarDict(dir, 'words', { entries });
    writeStarDict(join(dir, 'short'), 'words', { entries: [['ka', 'x']] });
    copyFileSync(join(dir, 'short', 'words.dict'), join(dir, 'words.dict'));
    expect(() => readStarDict(ifo)).toThrow('points outside the .dict');
  });
});
