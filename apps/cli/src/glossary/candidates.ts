/**
 * Candidate authorities for new glossary entries, from an unpacked
 * `glossary.library` layer: which existing authorities share each entry's
 * Tibetan, Sanskrit or English names. The status is mechanical; the agent
 * still compares definitions before proposing anything.
 */

import { join } from 'node:path';
import { toEwtsWithWarnings } from '@eightyfourthousand/lib-tibetan';
import {
  removeDiacritics,
  removeSoftHyphens,
} from '@eightyfourthousand/lib-utils/string';
import { readTsv } from '../tibetan/corpus';

const MAX_TOHS = 12;
const MAX_NAMES = 8;
const MAX_DEFINITIONS = 3;
const MAX_DEFINITION_CHARS = 400;

const PARENTHETICAL = /\s*\([^)]*\)/g;
const CURLY_APOSTROPHES = /[‘’ʼʾ]/g;

type Kind = 'tibetan' | 'sanskrit' | 'english';
const KINDS: Kind[] = ['tibetan', 'sanskrit', 'english'];

/**
 * Wylie as a comparison key: lowercased, straight apostrophes, one space, no
 * closing shad. Not lib-tibetan's syllable keys, which drop digits and other
 * characters and so would merge names that differ only there.
 */
export const tibetanKey = (s: string) =>
  removeSoftHyphens(s)
    .normalize('NFC')
    .toLowerCase()
    .replace(CURLY_APOSTROPHES, "'")
    .replace(/[/|]+\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();

/** Sanskrit as a comparison key: no attestation note, space, hyphen or asterisk; ṁ as ṃ. */
export const sanskritKey = (s: string) =>
  removeSoftHyphens(s)
    .normalize('NFC')
    .toLowerCase()
    .replace(PARENTHETICAL, '')
    .replace(/ṁ/g, 'ṃ')
    .replace(/[-*\s]/g, '');

/** English as a comparison key: diacritics folded, no leading article. */
export const englishKey = (s: string) =>
  removeDiacritics(removeSoftHyphens(s))
    .toLowerCase()
    .replace(/^(the|an?)\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();

const KEYS: Record<Kind, (s: string) => string> = {
  tibetan: tibetanKey,
  sanskrit: sanskritKey,
  english: englishKey,
};

/** A new entry: an id of the caller's choosing and its names as apply-work-edits takes them. */
export interface NewEntry {
  id: string | number;
  names?: { language?: string; content?: string }[];
  definition?: string | null;
}

type Names = Record<Kind, string[]>;

export interface Candidate {
  authority: string;
  headword: string | null;
  headwordLanguage: string | null;
  standardDefinition: string | null;
  /** `strong` when it shares the Tibetan and, where the entry has one, the Sanskrit. */
  strength: 'strong' | 'partial';
  matched: Names;
  works: number;
  tohs: string[];
  names: Names;
  definitions: { toh: string | null; text: string }[];
}

export type Status = 'single' | 'several' | 'partial' | 'none';

export interface CandidateResult {
  id: string | number;
  english: string | null;
  tibetan: string[];
  sanskrit: string[];
  status: Status;
  candidates: Candidate[];
  newAuthority: { headword: string | null; headwordLanguage: string };
  warnings: string[];
}

/** A definition other works show for an authority, as the first of them stores it. */
export interface LibraryDefinition {
  html: string;
  /** Display text, as `plain` gives it. */
  text: string;
  /** Every Toh of every work that shows it, primary first, each once. */
  tohs: string[];
  /** Whether a work without a Toh shows it too. */
  untitled: boolean;
}

interface Usage {
  works: Set<string>;
  tohs: string[];
  names: Record<Kind, Set<string>>;
  /** By `definitionKey`, in library order. */
  definitions: Map<string, LibraryDefinition>;
}

export interface Library {
  authorities: Map<
    string,
    {
      headword: string | null;
      headwordLanguage: string | null;
      definition: string | null;
    }
  >;
  usage: Map<string, Usage>;
  index: Record<Kind, Map<string, Set<string>>>;
}

/** A library TSV cell as written: backslash escapes undone. */
export const unescape = (cell: string) =>
  cell.replace(
    /\\([\\tnr])/g,
    (_, c: string) => ({ '\\': '\\', t: '\t', n: '\n', r: '\r' })[c] ?? c,
  );

/** A library cell's names: comma-separated, unescaped. */
const values = (cell: string) =>
  unescape(cell)
    .split(/,\s*/)
    .map((v) => v.trim())
    .filter(Boolean);

/** A numeric entity's character, or the entity as written when out of range. */
const codePoint = (entity: string, n: number) =>
  n <= 0x10ffff ? String.fromCodePoint(n) : entity;

/** Tags that end a line of text: replaced by a space, so lines stay apart. */
const BREAKING_TAG =
  /<\/?(?:p|br|div|li|ul|ol|h[1-6]|blockquote|tr|td|th)\b[^>]*>/gi;

const NAMED = new Map([
  ['amp', '&'],
  ['lt', '<'],
  ['gt', '>'],
  ['quot', '"'],
  ['apos', "'"],
  ['nbsp', '\u00a0'],
]);

/**
 * Entities decoded in one pass, so `&amp;#160;` stays the text `&#160;`.
 * lib-utils' `decodeHtmlEntities` decodes one name after another and knows
 * no numeric entities. Names are case-sensitive, as browsers read them; an
 * unknown one stays as written.
 */
const decodeEntities = (s: string) =>
  s.replace(
    /&(?:#[xX]([0-9a-fA-F]+)|#(\d+)|([a-z]+));/g,
    (e, hex?: string, dec?: string, name?: string) =>
      hex
        ? codePoint(e, parseInt(hex, 16))
        : dec
          ? codePoint(e, Number(dec))
          : (NAMED.get(name ?? '') ?? e),
  );

/**
 * Visible text of HTML whose tags are handled: entities decoded after tags
 * are stripped (so an encoded < stays text), no soft hyphens, whitespace
 * collapsed.
 */
const visible = (s: string) =>
  removeSoftHyphens(decodeEntities(s.replace(/<[^>]*>/g, '')))
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Display text of stored HTML: block tags become spaces, so adjacent
 * paragraphs stay apart, other tags go, and whitespace is collapsed.
 */
export const textOf = (html: string) =>
  visible(html.replace(BREAKING_TAG, ' ').replace(/<[^>]*>/g, ''));

/** A library cell's display text. */
export const plain = (cell: string) => textOf(unescape(cell));

/**
 * Stored HTML as a key for telling definitions apart: its visible text with
 * markup removed (not spaced, so markup inside a word changes nothing) and
 * whitespace collapsed. Empty when nothing would show.
 */
export const definitionKey = (html: string) =>
  visible(html.replace(/<[^>]*>/g, ''));

const clip = (s: string) =>
  s.length > MAX_DEFINITION_CHARS ? `${s.slice(0, MAX_DEFINITION_CHARS)}…` : s;

/**
 * An entry's names by kind. Tibetan script (`bo`) is converted to Wylie;
 * one it cannot read with certainty is left out of matching and reported in
 * `ambiguous`.
 */
const entryNames = (entry: NewEntry): Names & { ambiguous: string[] } => {
  const names = {
    tibetan: [] as string[],
    sanskrit: [] as string[],
    english: [] as string[],
    ambiguous: [] as string[],
  };
  for (const { language, content } of entry.names ?? []) {
    if (!content) continue;
    if (language === 'Bo-Ltn') names.tibetan.push(content);
    else if (language === 'bo') {
      const { ewts, warnings } = toEwtsWithWarnings(content, {
        finalShad: 'drop',
      });
      // An uncertain reading is never matched on: it could name another term.
      if (warnings.length)
        names.ambiguous.push(...warnings.map((w) => `${ewts}: ${w}`));
      else names.tibetan.push(ewts);
    } else if (language?.startsWith('Sa')) names.sanskrit.push(content);
    else if (language === 'en') names.english.push(content);
  }
  return names;
};

/** The headword a new authority would get: Sanskrit, else Wylie, else English. */
const proposedHeadword = (names: Names) => {
  if (names.sanskrit.length)
    return {
      headword: removeSoftHyphens(names.sanskrit[0])
        .replace(PARENTHETICAL, '')
        .trim()
        .toLowerCase(),
      headwordLanguage: 'Sa-Ltn',
    };
  if (names.tibetan.length)
    return {
      headword: removeSoftHyphens(names.tibetan[0]).trim(),
      headwordLanguage: 'Bo-Ltn',
    };
  return { headword: names.english[0] ?? null, headwordLanguage: 'en' };
};

/** The headword `findCandidates` would propose for a new entry's authority. */
export const newAuthorityFor = (entry: NewEntry) =>
  proposedHeadword(entryNames(entry));

const HEADWORD_KIND: Record<string, Kind> = {
  'Sa-Ltn': 'sanskrit',
  'Bo-Ltn': 'tibetan',
  en: 'english',
};

/** The library in `dir`, indexed by name key, without `work`'s own entries. */
export function loadLibrary(dir: string, work?: string): Library {
  const authorities: Library['authorities'] = new Map(
    readTsv(join(dir, 'authorities.tsv')).map((a) => [
      a.uuid,
      {
        headword: unescape(a.headword) || null,
        headwordLanguage: a.headword_language || null,
        definition: plain(a.definition) || null,
      },
    ]),
  );
  const usage = new Map<string, Usage>();
  const index: Library['index'] = {
    tibetan: new Map(),
    sanskrit: new Map(),
    english: new Map(),
  };
  const add = (kind: Kind, value: string, authority: string) => {
    const key = KEYS[kind](value);
    if (!key) return;
    if (!index[kind].has(key)) index[kind].set(key, new Set());
    index[kind].get(key)?.add(authority);
  };
  for (const e of readTsv(join(dir, 'entries.tsv'))) {
    if (work && e.work === work) continue;
    const u: Usage = usage.get(e.authority) ?? {
      works: new Set(),
      tohs: [],
      names: { english: new Set(), tibetan: new Set(), sanskrit: new Set() },
      definitions: new Map(),
    };
    usage.set(e.authority, u);
    u.works.add(e.work);
    const tohs = e.toh.split(',').filter(Boolean);
    const toh = tohs[0];
    if (toh && !u.tohs.includes(toh)) u.tohs.push(toh);
    const names: Names = {
      tibetan: values(e.wylie),
      sanskrit: values(e.sanskrit),
      english: [...values(e.english), ...values(e.alternatives)],
    };
    for (const kind of KINDS) {
      for (const v of names[kind]) {
        add(kind, v, e.authority);
        u.names[kind].add(
          kind === 'sanskrit' ? v.replace(PARENTHETICAL, '') : v,
        );
      }
    }
    const html = unescape(e.definition);
    const key = definitionKey(html);
    if (key) {
      const d = u.definitions.get(key) ?? {
        html,
        text: textOf(html),
        tohs: [],
        untitled: false,
      };
      u.definitions.set(key, d);
      for (const t of tohs) if (!d.tohs.includes(t)) d.tohs.push(t);
      if (!tohs.length) d.untitled = true;
    }
  }
  // An authority's own headword is one of its names, even where no entry gives it.
  for (const [uuid, u] of usage) {
    const a = authorities.get(uuid);
    const kind = a?.headwordLanguage && HEADWORD_KIND[a.headwordLanguage];
    if (!kind || !a?.headword) continue;
    add(kind, a.headword, uuid);
    u.names[kind].add(a.headword);
  }
  return { authorities, usage, index };
}

const describe = (
  library: Library,
  uuid: string,
  matched: Names,
  strong: boolean,
): Candidate => {
  const a = library.authorities.get(uuid);
  const u = library.usage.get(uuid) as Usage;
  const names = (kind: Kind) => [...u.names[kind]].slice(0, MAX_NAMES);
  return {
    authority: uuid,
    headword: a?.headword ?? null,
    headwordLanguage: a?.headwordLanguage ?? null,
    standardDefinition: a?.definition ? clip(a.definition) : null,
    strength: strong ? 'strong' : 'partial',
    matched,
    works: u.works.size,
    tohs: u.tohs.slice(0, MAX_TOHS),
    names: {
      english: names('english'),
      tibetan: names('tibetan'),
      sanskrit: names('sanskrit'),
    },
    definitions: [...u.definitions.values()]
      .slice(0, MAX_DEFINITIONS)
      .map((d) => ({ toh: d.tohs[0] ?? null, text: clip(d.text) })),
  };
};

/** One entry's candidates, the strongest first, and its mechanical status. */
export function findCandidates(
  library: Library,
  entry: NewEntry,
): CandidateResult {
  const names = entryNames(entry);
  const hits = new Map<string, Names>();
  for (const kind of KINDS) {
    for (const v of names[kind]) {
      for (const uuid of library.index[kind].get(KEYS[kind](v)) ?? []) {
        const m = hits.get(uuid) ?? { tibetan: [], sanskrit: [], english: [] };
        if (!m[kind].includes(v)) m[kind].push(v);
        hits.set(uuid, m);
      }
    }
  }

  const isStrong = (m: Names) =>
    names.tibetan.length
      ? m.tibetan.length > 0 &&
        (!names.sanskrit.length || m.sanskrit.length > 0)
      : names.sanskrit.length > 0 && m.sanskrit.length > 0;
  const used = (uuid: string) => library.usage.get(uuid)?.works.size ?? 0;
  const byUse = (a: [string, Names], b: [string, Names]) =>
    used(b[0]) - used(a[0]);
  const all = [...hits];
  const source = all.filter(([, m]) => m.tibetan.length || m.sanskrit.length);
  const englishOnly = all.filter(
    ([, m]) => !m.tibetan.length && !m.sanskrit.length,
  );
  // An English-only match stays a rival unless its Tibetan or Sanskrit names
  // can be compared with the entry's in some language and differ there.
  const rivals = englishOnly.filter(([uuid]) => {
    const n = library.usage.get(uuid)?.names;
    return !(
      (names.tibetan.length && n?.tibetan.size) ||
      (names.sanskrit.length && n?.sanskrit.size)
    );
  });

  let status: Status;
  let chosen: [string, Names][];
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

  const warnings: string[] = names.ambiguous.map((w) => `tibetan-script: ${w}`);
  if (!names.sanskrit.length && names.tibetan.length)
    warnings.push('no-sanskrit: matched on Tibetan alone');

  return {
    id: entry.id,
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
}

/** Every entry's candidates, in input order, and the count per status. */
export function authorityCandidates(
  dir: string,
  entries: NewEntry[],
  work?: string,
) {
  const ids = new Set<string>();
  for (const entry of entries) {
    if (
      entry.id === undefined ||
      entry.id === null ||
      ids.has(String(entry.id))
    )
      throw new Error(
        `Every entry needs a unique id: ${JSON.stringify(entry.id)}`,
      );
    ids.add(String(entry.id));
  }
  const library = loadLibrary(dir, work);
  const results = entries.map((entry) => findCandidates(library, entry));
  const summary = {
    entries: results.length,
    single: 0,
    several: 0,
    partial: 0,
    none: 0,
  };
  for (const r of results) summary[r.status] += 1;
  return { results, summary };
}
