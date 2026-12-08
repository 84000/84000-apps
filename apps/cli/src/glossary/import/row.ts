import {
  fromEwtsWithWarnings,
  toEwtsWithWarnings,
} from '@eightyfourthousand/lib-tibetan';
import type { TableRow } from '../table/read';
import { wylieKey } from './entry-diff';
import { readMark, splitMark, type Attestation } from './attestation';
import type { Mapping } from './mapping';

/** A name a row gives, as apply-work-edits takes it. */
export interface RowName {
  language: string;
  content: string;
  /** The Tibetan script of a `Bo-Ltn` name, when the row gives it. */
  contentTransformed?: string;
  termType?: 'translationMain' | 'translationAlternative';
  /** Present only when the row marks the name. */
  attestation?: Attestation;
}

/** A table row read through the mapping. */
export interface ParsedRow {
  row: number;
  english: string | null;
  /** The English first, then alternatives, Wylie, Sanskrit and other languages. */
  names: RowName[];
  /** Plain text; null when no column gives one. */
  definition: string | null;
  /** Why the row can't be written; empty when it can. */
  problems: string[];
  warnings: string[];
}

const LIST = /\s*[,;\n]\s*/;
const LINES = /\s*[;\n]\s*/;

const split = (cell: string, separator: RegExp) =>
  cell
    .split(separator)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

const unique = <T>(items: T[], key: (t: T) => string) => {
  const seen = new Set<string>();
  return items.filter((t) => {
    const k = key(t);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};

/** Values of the columns mapped to `field`, or of `language` for `other`. */
function cellsOf(row: TableRow, mapping: Mapping, field: string) {
  return mapping.columns
    .filter((c) => c.field === field)
    .map((c) => ({
      cell: row.cells[c.column - 1] ?? '',
      language: c.language,
    }));
}

/** Lower-cases Wylie written in title case, which EWTS can't spell; case that spells a letter stays. */
function houseCase(wylie: string): string {
  const lower = wylie.toLowerCase();
  if (lower === wylie) return wylie;
  const spells = (w: string) => !fromEwtsWithWarnings(w).warnings.length;
  return !spells(wylie) && spells(lower) ? lower : wylie;
}

function tibetanNames(
  scripts: string[],
  wylies: string[],
  problems: string[],
  marks: Mapping['marks'],
): RowName[] {
  const marked = wylies.map((w) => splitMark(w));
  const attestationOf = (mark: string | null, name: string) => {
    if (mark === null) return undefined;
    const a = readMark(mark, marks);
    if (!a)
      problems.push(`can't read the attestation mark "${mark}" on "${name}"`);
    return a ?? undefined;
  };
  if (scripts.length && marked.length && scripts.length !== marked.length) {
    problems.push(
      `${scripts.length} Tibetan names but ${marked.length} Wylie names, so they can't be paired`,
    );
    return [];
  }
  const count = Math.max(scripts.length, marked.length);
  const names: RowName[] = [];
  for (let i = 0; i < count; i++) {
    const script = scripts[i];
    let content = marked[i]?.content && houseCase(marked[i].content);
    if (!content && script) {
      const { ewts, warnings } = toEwtsWithWarnings(script, {
        finalShad: 'drop',
      });
      if (warnings.length) {
        problems.push(
          `the Tibetan "${script}" can't be read with certainty (${warnings.join('; ')}): give its Wylie`,
        );
        continue;
      }
      content = ewts;
    }
    if (!content) continue;
    const attestation = attestationOf(marked[i]?.mark ?? null, content);
    names.push({
      language: 'Bo-Ltn',
      content,
      ...(script ? { contentTransformed: script } : {}),
      ...(attestation ? { attestation } : {}),
    });
  }
  return names;
}

function sanskritNames(
  cell: string,
  attestationCell: string | null,
  problems: string[],
  marks: Mapping['marks'],
): RowName[] {
  const marked = split(cell, LIST).map(splitMark);
  // Blank slots keep their place, so "; AS" marks only the second name; one
  // mark with no separator is for every name.
  const cellText = (attestationCell ?? '').replace(/[\s,;]+$/, '').trim();
  const column = !cellText
    ? []
    : LIST.test(cellText)
      ? cellText.split(LIST).map((s) => s.trim())
      : [cellText];
  if (column.length > 1 && column.length !== marked.length)
    problems.push(
      `${column.length} attestations for ${marked.length} Sanskrit names, so they can't be paired`,
    );
  return marked.map(({ content, mark }, i) => {
    const given =
      mark ?? ((column.length === 1 ? column[0] : column[i]) || null);
    if (given === null) return { language: 'Sa-Ltn', content };
    const attestation = readMark(given, marks);
    if (!attestation) {
      problems.push(
        `can't read the attestation mark "${given}" on "${content}"`,
      );
      return { language: 'Sa-Ltn', content };
    }
    return { language: 'Sa-Ltn', content, attestation };
  });
}

/** Read one table row into entry names and a definition, noting what blocks it. */
export function parseRow(row: TableRow, mapping: Mapping): ParsedRow {
  const problems: string[] = [];
  const warnings: string[] = [];
  const marks = mapping.marks ?? {};
  const first = (field: string) => cellsOf(row, mapping, field)[0]?.cell ?? '';
  // A cell of several lines gives the main translation first, then alternatives.
  const [english = null, ...extra] = first('english')
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  if (!english) problems.push('no English');
  if (extra.length)
    warnings.push(
      `the English cell has ${extra.length + 1} lines: "${english}" is read as the main translation and the rest as alternatives`,
    );

  const alternatives = [...extra, ...split(first('alternatives'), LINES)]
    .filter((a) => a !== english)
    .map(
      (content): RowName => ({
        language: 'en',
        content,
        termType: 'translationAlternative',
      }),
    );
  const before = problems.length;
  const tibetan = tibetanNames(
    split(first('tibetan'), LIST),
    split(first('wylie'), LIST),
    problems,
    marks,
  );
  if (!tibetan.length && problems.length === before)
    problems.push('no Tibetan');
  for (const name of tibetan) {
    if (!name.contentTransformed) continue;
    const { ewts } = toEwtsWithWarnings(name.contentTransformed, {
      finalShad: 'drop',
    });
    if (wylieKey(ewts) !== wylieKey(name.content))
      warnings.push(
        `the Wylie "${name.content}" does not spell the Tibetan "${name.contentTransformed}" (read as "${ewts}")`,
      );
  }
  const hasAttestation = mapping.columns.some((c) => c.field === 'attestation');
  const sanskrit = sanskritNames(
    first('sanskrit'),
    hasAttestation ? first('attestation') : null,
    problems,
    marks,
  );
  const others = cellsOf(row, mapping, 'other').flatMap(({ cell, language }) =>
    split(cell, LINES).map(
      (content): RowName => ({ language: language as string, content }),
    ),
  );
  const names = unique(
    [
      ...(english
        ? [
            {
              language: 'en',
              content: english,
              termType: 'translationMain',
            } as RowName,
          ]
        : []),
      ...alternatives,
      ...tibetan,
      ...sanskrit,
      ...others,
    ],
    (n) => `${n.language}\u0001${n.content}`,
  );
  const definition = first('definition').trim() || null;
  return { row: row.row, english, names, definition, problems, warnings };
}
