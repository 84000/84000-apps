import {
  fromEwtsWithWarnings,
  toEwtsWithWarnings,
} from '@eightyfourthousand/lib-tibetan';
import {
  escapeHtml,
  htmlToText,
  removeSoftHyphens,
} from '@eightyfourthousand/lib-utils/string';
import { englishKey, sanskritKey } from '../candidates';
import type { ParsedRow, RowName } from './row';

/** A stored name, as `raw/glossary.jsonl` holds it. */
export interface StoredName {
  glossaryUuid: string;
  language: string | null;
  content: string;
  contentTransformed: string | null;
  termType: string | null;
  attestation: string | null;
}

/** A stored entry, as `raw/glossary.jsonl` holds it. */
export interface StoredEntry {
  uuid: string;
  anchor?: string;
  authorityUuid: string;
  definition: string | null;
  definitionRend?: string | null;
  glossMode?: string | null;
  names: StoredName[];
  english?: string | null;
  /** The authority and its standard definition, `''` when it has none. */
  authority?: { uuid: string; headword: string | null; definition: string };
  /** The definition the reader shows, `''` when it shows none. */
  readerDefinition?: string;
}

/**
 * Why a patch of a stored entry could not be guarded against a relink, or null
 * when it can: the patch expects `authorityUuid`, and a snapshot reads
 * `authority` apart from it.
 */
export function authorityFault(entry: StoredEntry) {
  if (!entry.authorityUuid) return 'missing';
  if (entry.authority && entry.authority.uuid !== entry.authorityUuid)
    return 'relinked';
  return null;
}

/** A name as an op's `names` or `expect.names` takes it. */
export type OpName = {
  glossaryUuid?: string;
  language: string;
  content: string;
  contentTransformed?: string | null;
  termType?: string | null;
  attestation?: string | null;
};

/** What a matched row would change in its entry; empty `set` when nothing differs. */
export interface EntryDiff {
  set: { names?: OpName[]; definition?: string };
  expect: {
    authority: string;
    names?: OpName[];
    definition?: string | null;
    definitionRend?: string | null;
  };
  /** One line per change, for the report. */
  changes: string[];
  /** Why the change can't be written. */
  problems: string[];
  /** What the editor should know before it is written. */
  warnings: string[];
  /** The row's definition is not written: the entry shows its authority's. */
  authorityDefinition?: boolean;
}

const LANGUAGE: Record<string, string> = {
  en: 'English',
  'Bo-Ltn': 'Wylie',
  'Sa-Ltn': 'Sanskrit',
};
const label = (language: string) => LANGUAGE[language] ?? language;

/**
 * Wylie as a key for matching: as `tibetanKey` in candidates, but keeping
 * case, which tells letters apart in EWTS (`ta` ཏ, `Ta` ཊ).
 */
export const wylieKey = (s: string) =>
  removeSoftHyphens(s)
    .normalize('NFC')
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[/|]+\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();

/** Key that pairs two names of one language as the same name. */
export function nameKey(language: string | null, content: string): string {
  if (language === 'en') return englishKey(content);
  if (language === 'Bo-Ltn') return wylieKey(content);
  if (language?.startsWith('Sa')) return sanskritKey(content);
  return removeSoftHyphens(content).normalize('NFC').toLowerCase().trim();
}

/** Text as compared for a change: apostrophe style, soft hyphens and spacing don't count. */
export const sameText = (a: string | null, b: string | null) => {
  const norm = (s: string | null) =>
    removeSoftHyphens(s ?? '')
      .normalize('NFC')
      .replace(/[‘’ʼ]/g, "'")
      .replace(/\s+/g, ' ')
      .trim();
  return norm(a) === norm(b);
};

/** The Wylie keys an entry's Tibetan names give, its script read as Wylie too. */
export function tibetanKeys(names: readonly StoredName[]): string[] {
  const keys = new Set<string>();
  for (const n of names) {
    if (n.language !== 'Bo-Ltn') continue;
    keys.add(wylieKey(n.content));
    if (n.contentTransformed) {
      const { ewts, warnings } = toEwtsWithWarnings(n.contentTransformed, {
        finalShad: 'drop',
      });
      if (!warnings.length) keys.add(wylieKey(ewts));
    }
  }
  keys.delete('');
  return [...keys];
}

const decodeNumeric = (s: string) =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) =>
      String.fromCodePoint(parseInt(h, 16)),
    )
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)));

const BLOCK_TAG = /<\/?(?:p|br|div|li|ul|ol|h\d)\b[^>]*>/gi;

/**
 * A definition as plain text, for comparing a stored one with a table's:
 * paragraphs and line breaks become spaces, inline markup goes, and soft
 * hyphens and apostrophe style don't count.
 */
export const definitionText = (html: string | null) =>
  removeSoftHyphens(
    htmlToText(decodeNumeric((html ?? '').replace(BLOCK_TAG, ' '))),
  )
    .normalize('NFC')
    .replace(/[‘’ʼ]/g, "'");

/** Markup a table's plain-text definition can't carry: anything but paragraphs. */
const FORMATTING = /<(?!\/?(?:p|br)\b)[a-z]/i;

/** A definition clipped for a one-line warning. */
const clip = (text: string) => {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > 120 ? `${line.slice(0, 120)}…` : line;
};

/** A table's plain-text definition as entry HTML: one paragraph per line. */
export const definitionHtml = (text: string) =>
  text
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${escapeHtml(p)}</p>`)
    .join('');

const asOpName = (n: StoredName): OpName => ({
  glossaryUuid: n.glossaryUuid,
  language: n.language ?? '',
  content: n.content,
  contentTransformed: n.contentTransformed,
  termType: n.termType,
  attestation: n.attestation,
});

const asExpectName = (n: OpName): OpName => {
  const { glossaryUuid, ...rest } = n;
  return glossaryUuid === undefined ? n : rest;
};

/**
 * A name as it is written: a Wylie name the row gives without its script
 * gets the script spelled from the Wylie, which apply-work-edits needs. A
 * Wylie whose script does not read back as the same Wylie is a problem.
 */
function written(n: RowName, problems: string[]): OpName {
  if (n.language !== 'Bo-Ltn' || n.contentTransformed) return { ...n };
  const { tibetan, warnings } = fromEwtsWithWarnings(n.content, {
    finalShad: 'add',
  });
  if (warnings.length)
    problems.push(
      `the Wylie "${n.content}" can't be spelled in Tibetan script with certainty (${warnings.map((w) => w.replace(/\.$/, '')).join('; ')}): give its Tibetan`,
    );
  return { ...n, contentTransformed: tibetan };
}

/** The new entry a row describes, as `upsert-glossary-entry` takes it without `authority`. */
export function newEntry(row: ParsedRow) {
  const problems: string[] = [];
  const names = row.names.map((n) => written(n, problems));
  // As the per-work import did: an entry's own definition stands alone,
  // and one without a definition shows its authority's.
  const entry = row.definition
    ? {
        names,
        definition: definitionHtml(row.definition),
        definitionRend: 'incompatibleWithStandard',
      }
    : { names, definitionRend: 'overrideWithStandard' };
  return { entry, problems };
}

function pairName(
  n: RowName,
  names: OpName[],
  paired: Set<OpName>,
): OpName | undefined {
  const key = nameKey(n.language, n.content);
  if (n.termType === 'translationMain') {
    // The same English stored as an alternative is promoted, not added again.
    return (
      names.find(
        (s) => s.language === 'en' && nameKey('en', s.content) === key,
      ) ??
      names.find(
        (s) => s.language === 'en' && s.termType !== 'translationAlternative',
      ) ??
      names.find((s) => s.language === 'en')
    );
  }
  return names.find(
    (s) =>
      !paired.has(s) &&
      s.language === n.language &&
      nameKey(s.language, s.content) === key,
  );
}

/**
 * What a row would change in the entry it matched. Names are added or
 * corrected, never removed: a stored name the row does not give is kept.
 * A definition is changed only when the row gives one that reads differently.
 */
export function diffEntry(row: ParsedRow, stored: StoredEntry): EntryDiff {
  let names = stored.names.map(asOpName);
  const paired = new Set<OpName>();
  const changes: string[] = [];
  const problems: string[] = [];
  const warnings: string[] = [];
  for (const n of row.names) {
    const s = pairName(n, names, paired);
    if (
      s &&
      n.termType === 'translationMain' &&
      s.termType === 'translationAlternative' &&
      nameKey('en', s.content) === nameKey('en', n.content)
    ) {
      // The row's main English is stored as an alternative: swap them, and
      // keep the old main as an alternative. The main name stays first.
      for (const x of names)
        if (
          x !== s &&
          x.language === 'en' &&
          x.termType !== 'translationAlternative'
        ) {
          x.termType = 'translationAlternative';
          changes.push(`English "${x.content}" becomes an alternative`);
        }
      s.termType = 'translationMain';
      changes.push(`English "${s.content}" becomes the main translation`);
      names = [s, ...names.filter((x) => x !== s)];
    }
    if (!s) {
      if (n.language === 'en' && n.termType !== 'translationMain') {
        const key = nameKey('en', n.content);
        if (
          names.some(
            (x) => x.language === 'en' && nameKey('en', x.content) === key,
          )
        )
          continue;
      }
      const added = written(n, problems);
      names.push(added);
      paired.add(added);
      changes.push(`add ${label(n.language)} "${n.content}"`);
      continue;
    }
    paired.add(s);
    if (!sameText(s.content, n.content)) {
      changes.push(`${label(n.language)} "${s.content}" → "${n.content}"`);
      s.content = n.content;
      if (n.language === 'Bo-Ltn')
        s.contentTransformed = written(n, problems).contentTransformed;
    } else if (
      n.language === 'Bo-Ltn' &&
      n.contentTransformed &&
      !sameText(s.contentTransformed ?? null, n.contentTransformed)
    ) {
      changes.push(
        `Tibetan "${s.contentTransformed ?? ''}" → "${n.contentTransformed}"`,
      );
      s.contentTransformed = n.contentTransformed;
    }
    if (n.attestation && n.attestation !== s.attestation) {
      changes.push(
        `${label(n.language)} "${n.content}" attestation ${s.attestation ?? 'none'} → ${n.attestation}`,
      );
      s.attestation = n.attestation;
    }
  }
  const diff: EntryDiff = {
    set: {},
    expect: { authority: stored.authorityUuid },
    changes,
    problems,
    warnings,
  };
  if (changes.length) {
    diff.set.names = names;
    diff.expect.names = stored.names.map(asOpName).map(asExpectName);
    if (stored.names.some((n) => !n.language))
      problems.push(
        'the entry has a name with no language, which a names update cannot carry: fix it in the editor first',
      );
  }
  if (
    row.definition &&
    definitionText(stored.definition) !==
      definitionText(definitionHtml(row.definition))
  ) {
    // An entry that shows its authority's definition would hide one written
    // to it; a table exported from the reader carries the authority's text.
    if (stored.definitionRend === 'overrideWithStandard') {
      diff.authorityDefinition = true;
      return diff;
    }
    if (stored.definition && FORMATTING.test(stored.definition))
      warnings.push(
        `the stored definition has formatting the table's plain text replaces: "${clip(definitionText(stored.definition))}" → "${clip(row.definition)}"`,
      );
    diff.set.definition = definitionHtml(row.definition);
    diff.expect.definition = stored.definition;
    if (stored.definitionRend !== undefined)
      diff.expect.definitionRend = stored.definitionRend;
    changes.push(stored.definition ? 'definition changed' : 'definition added');
  }
  return diff;
}
