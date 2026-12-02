#!/usr/bin/env node
// Finds the existing authorities that new glossary entries could be linked to,
// from an unpacked `glossary.library` layer. No dependencies.
//
//   node authority-candidates.mjs <library-dir> <entries.json> <out-dir>
//                                 [--work <work uuid>]
//
// <library-dir> holds the layer's entries.tsv and authorities.tsv.
// <entries.json> is a JSON array of the entries being added, each with an `id`
// of your choosing and the entry's `names` as apply-work-edits takes them
// ({ language, content }), plus optional `definition`.
// `--work` is the work the entries are being added to: its own published
// entries are left out, so every candidate is one other works use.
//
// Writes <out-dir>/candidates.json, one item per entry in input order, and
// <out-dir>/summary.json with the counts per status. The status is mechanical
// (which names matched which authorities); the agent still compares
// definitions before proposing anything.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const MAX_TOHS = 12;
const MAX_NAMES = 8;
const MAX_DEFINITIONS = 3;
const MAX_DEFINITION_CHARS = 400;

const SHY = /\u00ad/g;
const APOSTROPHES = /[‘’ʼʾ]/g;
const PARENTHETICAL = /\s*\([^)]*\)/g;

/** Wylie as a comparison key: straight apostrophes, no shad, one space. */
const tibetanKey = (s) =>
  s
    .normalize('NFC')
    .toLowerCase()
    .replace(SHY, '')
    .replace(APOSTROPHES, "'")
    .replace(/[/|]+\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();

/** Sanskrit as a comparison key: no attestation note, space, hyphen, asterisk or soft hyphen; ṁ as ṃ. */
const sanskritKey = (s) =>
  s
    .normalize('NFC')
    .toLowerCase()
    .replace(SHY, '')
    .replace(PARENTHETICAL, '')
    .replace(/ṁ/g, 'ṃ')
    .replace(/[-*\s]/g, '');

/** English as a comparison key: diacritics folded, no leading article. */
const englishKey = (s) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(SHY, '')
    .replace(/^(the|an?)\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();

const KEYS = {
  tibetan: tibetanKey,
  sanskrit: sanskritKey,
  english: englishKey,
};

/** A library cell's values: comma-separated, unescaped. */
const unescape = (cell) =>
  (cell ?? '').replace(
    /\\([\\tnr])/g,
    (_, c) => ({ '\\': '\\', t: '\t', n: '\n', r: '\r' })[c],
  );
const values = (cell) =>
  unescape(cell)
    .split(/,\s*/)
    .map((v) => v.trim())
    .filter(Boolean);

const readTsv = (path) => {
  if (!existsSync(path)) throw new Error(`Not found: ${path}`);
  const [head, ...rows] = readFileSync(path, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => l.split('\t'));
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
};

/** A numeric entity's character, or the entity as written when out of range. */
const codePoint = (entity, n) =>
  n <= 0x10ffff ? String.fromCodePoint(n) : entity;

const plain = (html) =>
  unescape(html)
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (e, h) => codePoint(e, parseInt(h, 16)))
    .replace(/&#(\d+);/g, (e, d) => codePoint(e, Number(d)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();

const clip = (s) =>
  s.length > MAX_DEFINITION_CHARS ? `${s.slice(0, MAX_DEFINITION_CHARS)}…` : s;

/** An entry's names by kind, from apply-work-edits `names`. */
const entryNames = (entry) => {
  const names = { tibetan: [], sanskrit: [], english: [], tibetanScript: [] };
  for (const { language, content } of entry.names ?? []) {
    if (!content) continue;
    if (language === 'Bo-Ltn') names.tibetan.push(content);
    else if (language === 'bo') names.tibetanScript.push(content);
    else if (language?.startsWith('Sa')) names.sanskrit.push(content);
    else if (language === 'en') names.english.push(content);
  }
  return names;
};

/** The headword a new authority would get: Sanskrit, else Wylie, else English. */
const proposedHeadword = (names) => {
  if (names.sanskrit.length)
    return {
      headword: names.sanskrit[0]
        .replace(SHY, '')
        .replace(PARENTHETICAL, '')
        .trim()
        .toLowerCase(),
      headwordLanguage: 'Sa-Ltn',
    };
  if (names.tibetan.length)
    return {
      headword: names.tibetan[0].replace(SHY, '').trim(),
      headwordLanguage: 'Bo-Ltn',
    };
  return { headword: names.english[0] ?? null, headwordLanguage: 'en' };
};

/** The library, indexed by name key, without the target work's entries. */
const loadLibrary = (dir, work) => {
  const authorities = new Map(
    readTsv(join(dir, 'authorities.tsv')).map((a) => [
      a.uuid,
      {
        headword: unescape(a.headword) || null,
        headwordLanguage: a.headword_language || null,
        definition: plain(a.definition) || null,
      },
    ]),
  );
  const usage = new Map();
  const index = { tibetan: new Map(), sanskrit: new Map(), english: new Map() };
  const add = (kind, value, authority) => {
    const key = KEYS[kind](value);
    if (!key) return;
    if (!index[kind].has(key)) index[kind].set(key, new Set());
    index[kind].get(key).add(authority);
  };
  for (const e of readTsv(join(dir, 'entries.tsv'))) {
    if (work && e.work === work) continue;
    const u = usage.get(e.authority) ?? {
      works: new Set(),
      tohs: [],
      names: { english: new Set(), tibetan: new Set(), sanskrit: new Set() },
      definitions: new Map(),
    };
    usage.set(e.authority, u);
    u.works.add(e.work);
    const toh = (e.toh ?? '').split(',')[0];
    if (toh && !u.tohs.includes(toh)) u.tohs.push(toh);
    const names = {
      tibetan: values(e.wylie),
      sanskrit: values(e.sanskrit),
      english: [...values(e.english), ...values(e.alternatives)],
    };
    for (const [kind, list] of Object.entries(names)) {
      for (const v of list) {
        add(kind, v, e.authority);
        u.names[kind].add(
          kind === 'sanskrit' ? v.replace(PARENTHETICAL, '') : v,
        );
      }
    }
    const definition = plain(e.definition);
    if (definition && !u.definitions.has(definition))
      u.definitions.set(definition, toh || null);
  }
  // An authority's own headword is one of its names, even where no entry gives it.
  const HEADWORD_KIND = {
    'Sa-Ltn': 'sanskrit',
    'Bo-Ltn': 'tibetan',
    en: 'english',
  };
  for (const [uuid, u] of usage) {
    const a = authorities.get(uuid);
    const kind = HEADWORD_KIND[a?.headwordLanguage];
    if (!kind || !a.headword) continue;
    add(kind, a.headword, uuid);
    u.names[kind].add(a.headword);
  }
  return { authorities, usage, index };
};

const describe = (library, uuid, match, strong) => {
  const a = library.authorities.get(uuid) ?? {};
  const u = library.usage.get(uuid);
  return {
    authority: uuid,
    headword: a.headword ?? null,
    headwordLanguage: a.headwordLanguage ?? null,
    standardDefinition: a.definition ? clip(a.definition) : null,
    strength: strong ? 'strong' : 'partial',
    matched: match,
    works: u.works.size,
    tohs: u.tohs.slice(0, MAX_TOHS),
    names: Object.fromEntries(
      Object.entries(u.names).map(([k, s]) => [k, [...s].slice(0, MAX_NAMES)]),
    ),
    definitions: [...u.definitions]
      .slice(0, MAX_DEFINITIONS)
      .map(([text, toh]) => ({ toh, text: clip(text) })),
  };
};

/** One entry's candidates and mechanical status. */
const findCandidates = (library, item) => {
  const names = entryNames(item);
  const hits = new Map();
  const look = (kind) => {
    for (const v of names[kind]) {
      for (const uuid of library.index[kind].get(KEYS[kind](v)) ?? []) {
        const m = hits.get(uuid) ?? { tibetan: [], sanskrit: [], english: [] };
        if (!m[kind].includes(v)) m[kind].push(v);
        hits.set(uuid, m);
      }
    }
  };
  look('tibetan');
  look('sanskrit');
  look('english');

  const isStrong = (m) =>
    names.tibetan.length
      ? m.tibetan.length > 0 &&
        (!names.sanskrit.length || m.sanskrit.length > 0)
      : names.sanskrit.length > 0 && m.sanskrit.length > 0;
  const byUse = (a, b) =>
    library.usage.get(b[0]).works.size - library.usage.get(a[0]).works.size;
  const source = [...hits].filter(
    ([, m]) => m.tibetan.length || m.sanskrit.length,
  );
  const englishOnly = [...hits].filter(
    ([, m]) => !m.tibetan.length && !m.sanskrit.length,
  );
  // An English-only match stays a rival unless its Tibetan or Sanskrit names
  // can be compared with the entry's in some language and differ there.
  const rivals = englishOnly.filter(([uuid]) => {
    const n = library.usage.get(uuid).names;
    return !(
      (names.tibetan.length && n.tibetan.size) ||
      (names.sanskrit.length && n.sanskrit.size)
    );
  });

  let status;
  let chosen;
  if (source.length) {
    chosen = [
      ...source.sort(
        (a, b) =>
          Number(isStrong(b[1])) - Number(isStrong(a[1])) || byUse(a, b),
      ),
      ...rivals.sort(byUse),
    ];
    if (chosen.length > 1) status = 'several';
    else status = isStrong(source[0][1]) ? 'single' : 'partial';
  } else if (englishOnly.length) {
    status = 'partial';
    chosen = englishOnly.sort(byUse);
  } else {
    status = 'none';
    chosen = [];
  }

  const warnings = [];
  if (names.tibetanScript.length && !names.tibetan.length)
    warnings.push('tibetan-script-only: transliterate to Wylie and run again');
  if (!names.sanskrit.length && names.tibetan.length)
    warnings.push('no-sanskrit: matched on Tibetan alone');

  return {
    id: item.id,
    english: names.english[0] ?? null,
    tibetan: names.tibetan,
    sanskrit: names.sanskrit,
    status,
    candidates: chosen.map(([uuid, m]) =>
      describe(library, uuid, m, isStrong(m)),
    ),
    newAuthority: proposedHeadword(names),
    warnings,
  };
};

const main = (argv) => {
  const args = [...argv];
  const flag = (name) => {
    const i = args.indexOf(name);
    if (i < 0) return { given: false };
    const [, value] = args.splice(i, 2);
    return { given: true, value };
  };
  const work = flag('--work');
  const [dir, entriesPath, out] = args;
  if (!dir || !entriesPath || !out || (work.given && !work.value)) {
    console.error(
      'usage: authority-candidates.mjs <library-dir> <entries.json> <out-dir> [--work <uuid>]',
    );
    process.exit(2);
  }
  const items = JSON.parse(readFileSync(entriesPath, 'utf8'));
  if (!Array.isArray(items)) throw new Error('entries.json must be an array');
  const ids = new Set();
  for (const item of items) {
    if (item.id === undefined || item.id === null || ids.has(String(item.id)))
      throw new Error(
        `Every entry needs a unique id: ${JSON.stringify(item.id)}`,
      );
    ids.add(String(item.id));
  }
  const library = loadLibrary(dir, work.value);
  const results = items.map((item) => findCandidates(library, item));
  const summary = {
    entries: results.length,
    single: 0,
    several: 0,
    partial: 0,
    none: 0,
  };
  for (const r of results) summary[r.status] += 1;
  mkdirSync(out, { recursive: true });
  writeFileSync(
    join(out, 'candidates.json'),
    JSON.stringify(results, null, 2) + '\n',
  );
  writeFileSync(
    join(out, 'summary.json'),
    JSON.stringify(summary, null, 2) + '\n',
  );
  console.log(JSON.stringify(summary));
};

main(process.argv.slice(2));
