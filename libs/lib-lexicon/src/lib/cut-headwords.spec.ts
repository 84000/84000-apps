import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Dictionary } from './manifest';
import { buildRows } from './rows';
import { writeStarDict, type Fixture } from './stardict-fixture';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'lexicon-cut-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const dictionary = (
  slug: string,
  change: Partial<Dictionary> = {},
): Dictionary => ({
  slug,
  title: 'Invented',
  citation: null,
  license: 'Invented for a test',
  decision: 'load',
  permission: 'editor.read',
  languages: {
    headword: 'bo',
    definition: ['bo'],
    headword_spelling: 'wylie',
    key_spelling: null,
  },
  equivalents: null,
  external_processing: { allowed: false, reason: 'test' },
  machine_generated: false,
  format: 'stardict',
  files: `${slug}.ifo`,
  ...change,
});

/** Writes `short` with the rule and `other` beside it, then builds `short`. */
const build = (
  entries: Fixture['entries'],
  headwords: string[],
  other: Partial<Dictionary> = {},
  keys?: Fixture['keys'],
) => {
  writeStarDict(dir, 'short', { entries, keys });
  writeStarDict(dir, 'other', {
    entries: headwords.map((headword) => [headword, 'x']),
  });
  const short = dictionary('short', {
    recover_cut_headwords: true,
    ...(keys && {
      languages: { ...dictionary('').languages, key_spelling: 'wylie' },
    }),
  });
  return buildRows(short, dir, [short, dictionary('other', other)]);
};

const words = (rows: ReturnType<typeof build>) =>
  rows.keys.map((k) => k.keyNormalized);

describe('cut headwords', () => {
  it('always rejoins a lone particle before a shad', () => {
    const rows = build(
      [
        ['thugs mug', 'pa/ sems skyo ba'],
        ["'bras bu'i theg", 'po/1) x'],
        ['sprog', 'ma//'],
        ['ka', 'mo/'],
      ],
      [],
    );
    expect(words(rows)).toEqual([
      'thugs mug pa',
      "'bras bu'i theg po",
      'sprog ma',
      'ka mo',
    ]);
    expect(rows.cutHeadwordKeys).toBe(4);
  });

  it('rejoins up to three syllables that another dictionary confirms', () => {
    const rows = build(
      [
        ['nang gi theg', 'pa gsum/ x'],
        ['rgya', 'chen\npo mo/ x'],
        ['kos ko', "ma ne'am/ x"],
        ['ka', 'kha ga nga ca/ x'],
      ],
      ['nang gi theg pa gsum', 'rgya chen po mo', 'ka kha ga nga ca'],
    );
    expect(words(rows)).toEqual(['nang gi theg pa gsum', 'rgya chen po mo']);
  });

  it('adds nothing without a shad straight after the syllables', () => {
    const rows = build(
      [
        ['ka', 'pa dang/'],
        ['kha', 'pa /'],
        ['ga', '(pa/)'],
        ['nga', '.../'],
      ],
      ['ka pa', 'kha pa', 'ga pa', 'nga ...'],
    );
    expect(words(rows)).toEqual([]);
    expect(rows.cutHeadwordKeys).toBe(0);
  });

  it("doesn't confirm a word with a Sanskrit dictionary or its own", () => {
    const sanskrit = {
      languages: {
        headword: 'sa',
        definition: ['en'],
        headword_spelling: 'iast',
        key_spelling: null,
      },
    } satisfies Partial<Dictionary>;
    const entries: Fixture['entries'] = [
      ['nang', 'gi/'],
      ['nang gi', 'x'],
    ];
    expect(words(build(entries, ['nang gi'], sanskrit))).toEqual([]);
    expect(words(build(entries, []))).toEqual([]);
  });

  it('names the other dictionary when its files are wrong', () => {
    writeStarDict(dir, 'short', { entries: [['sprog', 'ma/']] });
    writeStarDict(dir, 'other', {
      entries: [['ka', 'x']],
      header: { wordcount: 5 },
    });
    const short = dictionary('short', { recover_cut_headwords: true });
    expect(() => buildRows(short, dir, [short, dictionary('other')])).toThrow(
      'reading other: wordcount',
    );
  });

  it('numbers the added keys after the file’s own', () => {
    const rows = build([['sprog', 'ma/']], [], {}, [['sprogs', 0]]);
    expect(rows.keys).toEqual([
      expect.objectContaining({ position: 0, key: 'sprogs' }),
      {
        entryPosition: 0,
        position: 1,
        key: 'sprog ma',
        keyNormalized: 'sprog ma',
      },
    ]);
    expect(rows.entries[0]).toMatchObject({
      headword: 'sprog',
      definition: 'ma/',
    });
  });
});
