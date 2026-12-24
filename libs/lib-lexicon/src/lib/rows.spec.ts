import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Dictionary } from './manifest';
import { buildRows } from './rows';
import { writeStarDict, type Fixture } from './stardict-fixture';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'lexicon-rows-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const dictionary = (change: Partial<Dictionary> = {}): Dictionary => ({
  slug: 'words',
  title: 'Invented',
  citation: null,
  license: 'Invented for a test',
  decision: 'load',
  permission: 'editor.read',
  languages: {
    headword: 'bo',
    definition: ['sa'],
    headword_spelling: 'wylie',
    key_spelling: null,
  },
  equivalents: {
    pattern: 'term-list',
    language: 'sa',
    spelling: 'harvard-kyoto',
  },
  external_processing: { allowed: false, reason: 'test' },
  machine_generated: false,
  format: 'stardict',
  files: 'words.ifo',
  ...change,
});

const build = (fixture: Fixture, change?: Partial<Dictionary>) => {
  writeStarDict(dir, 'words', fixture);
  return buildRows(dictionary(change), dir, []);
};

describe('buildRows', () => {
  it('keeps the file text beside the normalized forms', () => {
    const { entries, equivalents } = build({
      entries: [["'od gsal/", 'prabhAsvara. zUnya']],
      type: 'h',
    });
    expect(entries).toEqual([
      {
        position: 0,
        headword: "'od gsal/",
        headwordNormalized: "'od gsal",
        definition: 'prabhAsvara. zUnya',
        definitionText: 'prabhAsvara. zUnya',
      },
    ]);
    expect(equivalents).toEqual([
      {
        entryPosition: 0,
        position: 0,
        language: 'sa',
        term: 'prabhAsvara',
        termNormalized: 'prabhāsvara',
      },
      {
        entryPosition: 0,
        position: 1,
        language: 'sa',
        term: 'zUnya',
        termNormalized: 'śūnya',
      },
    ]);
  });

  it('counts entries without equivalents and damaged ones', () => {
    const rows = build({
      entries: [
        ['ka', 'dharma'],
        ['kha', '-'],
        ['ga', 'caramaz_lR_zH%-parigraha'],
      ],
    });
    expect(rows.withoutEquivalents).toBe(1);
    expect(rows.damaged).toBe(1);
  });

  it('normalizes lookup keys against the entry they name', () => {
    const sanskrit = {
      headword: 'sa',
      definition: ['en'],
      headword_spelling: 'devanagari',
      key_spelling: 'monier-williams-keys',
    } satisfies Dictionary['languages'];
    const fixture: Fixture = {
      entries: [
        ['व्यूह', 'one'],
        ['प्रउग', 'two'],
      ],
      keys: [
        ['H_pra_uga', 1],
        ['vyuuha_pr', 0],
      ],
    };
    const { keys } = build(fixture, { languages: sanskrit, equivalents: null });
    expect(keys).toEqual([
      {
        entryPosition: 1,
        position: 0,
        key: 'H_pra_uga',
        keyNormalized: 'prauga',
      },
      {
        entryPosition: 0,
        position: 1,
        key: 'vyuuha_pr',
        keyNormalized: 'vyūha',
      },
    ]);
    expect(() =>
      build(fixture, { languages: { ...sanskrit, key_spelling: null } }),
    ).toThrow('needs a key_spelling');
  });
});
