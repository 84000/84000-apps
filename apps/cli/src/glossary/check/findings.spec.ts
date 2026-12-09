import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadLibrary } from '../candidates';
import type { StoredEntry } from '../import/entry-diff';
import { definitionCandidates, entryFindings } from './findings';

const AUTH = 'a0000000-0000-4000-8000-00000000000a';

const entry = (over: Partial<StoredEntry> = {}): StoredEntry => ({
  uuid: 'e0000000-0000-4000-8000-000000000001',
  anchor: 'g-e0000000',
  english: 'mind',
  authorityUuid: AUTH,
  definition: null,
  definitionRend: 'overrideWithStandard',
  glossMode: 'match',
  names: [],
  authority: { uuid: AUTH, headword: 'citta', definition: '' },
  readerDefinition: '',
  ...over,
});

const findings = (e: StoredEntry) =>
  entryFindings(
    e,
    () => null,
    () => [],
  );

describe('entryFindings', () => {
  it.each([
    'overrideWithStandard',
    'appendWithStandard',
    'prependWithStandard',
  ])(
    'flags a %s entry the reader shows with no definition',
    (definitionRend) => {
      expect(findings(entry({ definitionRend }))).toEqual([
        {
          kind: 'empty-definition',
          uuid: 'e0000000-0000-4000-8000-000000000001',
          anchor: 'g-e0000000',
          english: 'mind',
          definitionRend,
          authority: AUTH,
          candidates: null,
          contexts: [],
        },
      ]);
    },
  );

  it('counts an encoded soft hyphen or space as empty', () => {
    expect(
      findings(entry({ readerDefinition: '<p>&#173;&nbsp;</p>' })),
    ).toHaveLength(1);
  });

  it('counts a reader definition of markup alone as empty', () => {
    expect(findings(entry({ readerDefinition: '<p> <br/></p>' }))).toHaveLength(
      1,
    );
  });

  it('leaves alone an entry the reader shows a definition for', () => {
    expect(
      findings(
        entry({
          authority: { uuid: AUTH, headword: 'citta', definition: '<p>x</p>' },
          readerDefinition: '<p>x</p>',
        }),
      ),
    ).toEqual([]);
  });

  it('leaves alone incompatible and unset rends, which ignore the authority', () => {
    expect(
      findings(entry({ definitionRend: 'incompatibleWithStandard' })),
    ).toEqual([]);
    expect(findings(entry({ definitionRend: null }))).toEqual([]);
  });

  it('gives a hidden placeholder as stored and as plain text', () => {
    const [f] = findings(entry({ definition: '<p>use <i>standard</i></p>' }));
    expect(f).toMatchObject({
      ownDefinition: '<p>use <i>standard</i></p>',
      ownDefinitionText: 'use standard',
    });
  });

  it('gives no placeholder for an own definition of markup alone', () => {
    const [f] = findings(entry({ definition: '<p></p>' }));
    expect(f).not.toHaveProperty('ownDefinition');
  });

  it('flags a rend or mode outside the allowed values, bothWithStandard included', () => {
    const out = findings(
      entry({
        definitionRend: 'bothWithStandard',
        glossMode: 'loose',
        readerDefinition: 'x',
      }),
    );
    expect(out).toEqual([
      expect.objectContaining({
        kind: 'invalid-value',
        field: 'definitionRend',
        value: 'bothWithStandard',
      }),
      expect.objectContaining({
        kind: 'invalid-value',
        field: 'glossMode',
        value: 'loose',
      }),
    ]);
  });

  it('asks for candidates by the authority and contexts by the anchor', () => {
    const [f] = entryFindings(
      entry(),
      (a) => [{ definition: a, text: a, tohs: ['toh1'] }],
      (anchor) => [{ passage: 'p-1', label: '1.1', text: anchor }],
    );
    expect(f).toMatchObject({
      candidates: [{ definition: AUTH }],
      contexts: [{ text: 'g-e0000000' }],
    });
  });
});

describe('definitionCandidates', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'check-candidates-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const library = (rows: [string, string, string][]) => {
    writeFileSync(
      join(dir, 'authorities.tsv'),
      `uuid\theadword\theadword_language\tdefinition\n${AUTH}\tcitta\tSa-Ltn\t\n`,
    );
    writeFileSync(
      join(dir, 'entries.tsv'),
      [
        'uuid\tauthority\twork\ttoh\tenglish\talternatives\twylie\tsanskrit\tchinese\tpali\tdefinition',
        ...rows.map(
          ([work, toh, definition], i) =>
            `u${i}\t${AUTH}\t${work}\t${toh}\tmind\t\tsems\tcitta\t\t\t${definition}`,
        ),
      ].join('\n'),
    );
    return loadLibrary(dir, 'own');
  };

  it('groups by text, lists every Toh once, and puts the most shown first', () => {
    const lib = library([
      ['w1', 'toh1', '<p>The <i>mind</i>.</p>'],
      ['w2', 'toh2', '<p>Awareness.</p>'],
      ['w3', 'toh3,toh4', 'The  mind.'],
      ['w5', 'toh1', '<p>The mind.</p>'],
      ['w6', 'toh6', '<p> </p>'],
      ['own', 'toh9', '<p>Own.</p>'],
    ]);
    expect(definitionCandidates(lib, AUTH, ['toh9'])).toEqual([
      {
        definition: '<p>The <i>mind</i>.</p>',
        text: 'The mind.',
        tohs: ['toh1', 'toh3', 'toh4'],
      },
      { definition: '<p>Awareness.</p>', text: 'Awareness.', tohs: ['toh2'] },
    ]);
  });

  it("drops the work's own Tohs shown under another work", () => {
    const lib = library([['w1', 'toh9', '<p>Shared.</p>']]);
    expect(definitionCandidates(lib, AUTH, ['toh9'])).toEqual([]);
  });

  it('reads entities as the characters they show', () => {
    const lib = library([
      ['w1', 'toh1', '<p>The Buddha’s mind.</p>'],
      ['w2', 'toh2', '<p>The Buddha&#8217;s mind.</p>'],
      ['w3', 'toh3', '<p>&#160;</p>'],
    ]);
    expect(definitionCandidates(lib, AUTH, [])).toEqual([
      expect.objectContaining({
        text: 'The Buddha’s mind.',
        tohs: ['toh1', 'toh2'],
      }),
    ]);
  });

  it('keeps a definition from a work without a Toh', () => {
    const lib = library([
      ['w1', '', '<p>Untitled.</p>'],
      ['w2', 'toh9', '<p>Untitled.</p>'],
    ]);
    expect(definitionCandidates(lib, AUTH, ['toh9'])).toEqual([
      { definition: '<p>Untitled.</p>', text: 'Untitled.', tohs: [] },
    ]);
  });

  it('decodes entities once, and drops encoded soft hyphens', () => {
    const lib = library([
      ['w1', 'toh1', '<p>bodhi&#xAD;sattva</p>'],
      ['w2', 'toh2', '<p>bodhisattva</p>'],
      ['w3', 'toh3', '<p>&#173;</p>'],
      ['w4', 'toh4', '<p>&amp;#160;</p>'],
      ['w5', 'toh5', '<p>&NBSP;&constructor;</p>'],
    ]);
    expect(definitionCandidates(lib, AUTH, [])).toEqual([
      expect.objectContaining({ text: 'bodhisattva', tohs: ['toh1', 'toh2'] }),
      expect.objectContaining({ text: '&#160;', tohs: ['toh4'] }),
      expect.objectContaining({
        text: '&NBSP;&constructor;',
        tohs: ['toh5'],
      }),
    ]);
  });

  it('keeps encoded angle brackets as text', () => {
    const lib = library([['w1', 'toh1', '<p>&#60;mind&#62;</p>']]);
    expect(definitionCandidates(lib, AUTH, [])).toEqual([
      expect.objectContaining({ text: '<mind>' }),
    ]);
  });

  it('gives an empty list for an authority other works never define', () => {
    expect(definitionCandidates(library([]), AUTH, [])).toEqual([]);
  });
});
