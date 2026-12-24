/** The files of `work.lexicon`: one line per term and dictionary entry, and a README. */

import {
  TERM_MATCHES,
  type LexiconSource,
  type TermMatch,
  type WholeEntry,
} from '@eightyfourthousand/lib-lexicon/ssr';

export const ENTRIES_FILE = 'entries.jsonl';

/** Where a term came from. */
type TermOrigin = 'text' | 'glossary' | 'both';

/** One line of `entries.jsonl`, its fields in the order they are written. */
export interface LexiconLine {
  wylie: string;
  tibetan: string;
  from: TermOrigin;
  headword: string;
  /** The entry's lookup key, when the term matched that and not its headword. */
  key?: string;
  match: TermMatch['match'];
  source: string;
  entry: string;
  equivalents: { language: string; term: string }[];
  definition: string;
}

/** A term's best match in one entry, and where the term came from. */
export type LexiconMatch = TermMatch & { source: string; from: TermOrigin };

/** What one place that terms come from finds in each dictionary, by slug. */
export type LexiconMatches = ReadonlyMap<string, readonly TermMatch[]>;

const compare = <T extends string | number>(a: T, b: T) =>
  a < b ? -1 : a > b ? 1 : 0;

/** The better of two matches of one term in one entry, its headword over its keys. */
const better = (a: TermMatch, b: TermMatch): TermMatch => {
  const { match } =
    TERM_MATCHES.indexOf(a.match) <= TERM_MATCHES.indexOf(b.match) ? a : b;
  const byHeadword = [a, b].find((m) => m.key === undefined);
  const byKey = a.match === match ? a : b;
  return { ...(byHeadword ?? byKey), match };
};

/** One match for each term and entry, in the order of the lines. */
export const mergeMatches = (
  text: LexiconMatches,
  glossary: LexiconMatches,
): LexiconMatch[] => {
  const merged = new Map<string, LexiconMatch>();
  for (const [from, matches] of [
    ['text', text],
    ['glossary', glossary],
  ] as const) {
    for (const [source, found] of matches) {
      for (const match of found) {
        const id = `${match.wylie}\n${source}:${match.position}`;
        const known = merged.get(id);
        merged.set(id, {
          ...(known ? better(known, match) : match),
          source,
          from: known && known.from !== from ? 'both' : from,
        });
      }
    }
  }
  return [...merged.values()].sort(
    (a, b) =>
      compare(a.wylie, b.wylie) ||
      compare(a.source, b.source) ||
      a.position - b.position,
  );
};

const straight = (wylie: string) => wylie.replace(/[‘’]/g, "'");

/** Its line breaks written as spaces, so that a phrase is found across them. */
const oneLine = (text: string) => text.replace(/\s*[\r\n]+\s*/g, ' ').trim();

/** The `entries.jsonl` file. `entries` holds each source's, by position. */
export const renderEntries = (
  matches: readonly LexiconMatch[],
  entries: ReadonlyMap<string, ReadonlyMap<number, WholeEntry>>,
): string =>
  matches
    .map(({ wylie, tibetan, from, key, match, source, position }) => {
      const entry = entries.get(source)?.get(position);
      if (!entry) throw new Error(`No entry read for ${source}:${position}`);
      const line: LexiconLine = {
        wylie,
        tibetan,
        from,
        headword: straight(entry.headword),
        ...(key === undefined ? {} : { key: straight(key) }),
        match,
        source,
        entry: `${source}:${position}`,
        equivalents: entry.equivalents,
        definition: oneLine(entry.definition),
      };
      return `${JSON.stringify(line)}\n`;
    })
    .join('');

/** Why a dictionary can't match all of the terms, when it can't. */
export type DictionaryLimit = 'no-tibetan-headwords' | 'single-syllables';

const LIMITS: Record<DictionaryLimit, string> = {
  'no-tibetan-headwords':
    'It has no Tibetan headwords, so nothing here can match it. Use `search-dictionaries`.',
  'single-syllables':
    'Its headwords are all single syllables, so it matches only glossary terms, never the text. Use `search-dictionaries`.',
};

/** What the README says about one bundle. */
export interface LexiconSummary {
  included: readonly LexiconSource[];
  /** Named only when the request took the default dictionaries. */
  leftOut: readonly LexiconSource[];
  limits: ReadonlyMap<string, DictionaryLimit>;
  /** The Toh whose text was read, or why none was. */
  text:
    | { status: 'read'; toh: string; sides: number }
    | { status: 'no-folios'; toh: string | undefined }
    | { status: 'not-asked' };
  /** Other works on the only side of a work that starts and ends on one side. */
  sharedSide: readonly string[];
  /** Glossary terms with a Tibetan name, and how many of them no entry has. */
  glossaryTerms: number;
  glossaryTermsNotFound: number;
}

const textLine = ({ text }: LexiconSummary): string => {
  switch (text.status) {
    case 'read':
      return `The Degé text read is ${text.toh}, ${text.sides} folio side${text.sides === 1 ? '' : 's'}.`;
    case 'no-folios':
      return `No Degé folios are recorded for ${text.toh ?? 'this work'}, so only its glossary was matched.`;
    case 'not-asked':
      return 'The text was not matched (`fromText: false`), only the glossary.';
  }
};

const sentence = (text: string) => `${oneLine(text).replace(/\.$/, '')}.`;

const sourceItem = (
  source: LexiconSource,
  lines: number,
  limit: DictionaryLimit | undefined,
) =>
  [
    `- \`${source.slug}\`:`,
    sentence(source.title),
    ...(source.citation ? [sentence(source.citation)] : []),
    sentence(`License: ${source.licenseNote}`),
    `${lines} line${lines === 1 ? '' : 's'}.`,
    ...(limit ? [LIMITS[limit]] : []),
  ].join(' ');

export const renderLexiconReadme = (
  summary: LexiconSummary,
  matches: readonly LexiconMatch[],
): string => {
  const { included, leftOut, limits, sharedSide } = summary;
  const count = new Map<string, number>();
  for (const { source } of matches) {
    count.set(source, (count.get(source) ?? 0) + 1);
  }
  return `${[
    '# Dictionary entries for the terms of this work',
    '',
    "These entries come from third-party dictionaries. They are not 84000 content, and 84000 has not checked them. The work's own glossary comes first: use an entry here only where the glossary has no answer.",
    '',
    textLine(summary),
    ...(sharedSide.length > 0
      ? [
          `The work starts and ends on the same side, which also holds text of ${sharedSide.join(', ')}. Some terms may come from there.`,
        ]
      : []),
    '',
    `Glossary terms: ${summary.glossaryTerms}`,
    `Glossary terms not found: ${summary.glossaryTermsNotFound}`,
    `Lines: ${matches.length}`,
    '',
    'A glossary term counts only when it has a Tibetan name.',
    '',
    `## ${ENTRIES_FILE}`,
    '',
    'One JSON object per line, one line for each term and entry, by `wylie`, then `source`, then entry number.',
    '',
    '- `wylie`, `tibetan`: the term, without its attached particle when that was removed to find the entry.',
    '- `from`: `text`, `glossary` or `both`.',
    "- `headword`: the dictionary's own spelling. `key`: the entry's lookup key, only when the term matched that and not the headword.",
    "- `match`: `as-written`; `spelling-variant`, where the dictionary spells the term another way; or `particle-removed`, where the entry was found without `'i`, `'o`, `'am`, `'ang` or a final `s` or `r`. The last can lead to a different word, so check it against the text.",
    '- `source`, `entry`: the dictionary and the entry id.',
    '- `equivalents`: every one, `[{"language", "term"}]`. `definition`: the whole definition in plain text.',
    '',
    'How to search it:',
    '',
    "- The Wylie here has the straight apostrophe (`'`). The house glossary and `work.folios` write `’`. Search with `'`, or in Tibetan script.",
    '- Line breaks in a definition are written as spaces, and a double quote as `\\"`. `get-dictionary-entry` gives an entry with its original layout.',
    '- Compounds of two or more syllables are matched from the text, the longest that each dictionary has. For a verb, another single syllable or a part of a compound, use `search-dictionaries`.',
    '',
    '## Included dictionaries',
    '',
    ...included.map((source) =>
      sourceItem(source, count.get(source.slug) ?? 0, limits.get(source.slug)),
    ),
    ...(leftOut.length > 0
      ? [
          '',
          '## Left out',
          '',
          'These need a further permission. Someone who has it can name them in `dictionaries`.',
          '',
          ...leftOut.map(
            ({ slug, title, permission }) =>
              `- \`${slug}\`: ${sentence(title)} Needs \`${permission}\`.`,
          ),
        ]
      : []),
  ].join('\n')}\n`;
};
