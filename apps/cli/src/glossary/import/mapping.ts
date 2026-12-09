import { removeDiacritics } from '@eightyfourthousand/lib-utils/string';
import type { Table } from '../table/read';
import { ATTESTATIONS, type Attestation } from './attestation';

/** The entry fields a column can map to. */
export const FIELDS = [
  'english',
  'alternatives',
  'tibetan',
  'wylie',
  'sanskrit',
  'attestation',
  'other',
  'definition',
] as const;

export type Field = (typeof FIELDS)[number];

/** Fields at most one column may map to. */
const SINGLE: Field[] = [
  'english',
  'alternatives',
  'tibetan',
  'wylie',
  'sanskrit',
  'attestation',
  'definition',
];

/** One column and the entry field it maps to; `field: null` is not imported. */
export interface ColumnMapping {
  /** 1-based. */
  column: number;
  header: string;
  field: Field | null;
  /** For `other`: the names' language, such as `zh` or `Pi-Ltn`. */
  language?: string;
  samples?: string[];
}

/** How a table's columns map to entry fields, and any extra attestation marks. */
export interface Mapping {
  columns: ColumnMapping[];
  /** Marks this table uses beyond the ones read by default, each to an attestation. */
  marks?: Record<string, Attestation>;
}

const TIBETAN_SCRIPT = /[ༀ-࿿]/;

/** Header rules, tried in order; the first that matches proposes the field. */
const RULES: [RegExp, Field | ((samples: string[]) => Field), string?][] = [
  [/\balt|variant|synonym|other english/, 'alternatives'],
  [/wylie|ewts|translit/, 'wylie'],
  // "Sanskrit (attested)" holds Sanskrit names; "Attestation" holds marks.
  [/^attest|attestation|skt source|sanskrit source/, 'attestation'],
  [/sanskrit|^skt|^skr/, 'sanskrit'],
  [
    /tibetan|^tib\b|^bod\b/,
    // A Tibetan column of Latin letters holds Wylie; an empty one is script.
    (samples) =>
      samples.length && !samples.some((s) => TIBETAN_SCRIPT.test(s))
        ? 'wylie'
        : 'tibetan',
  ],
  [/definition|description|explanation|^gloss$/, 'definition'],
  [/chinese/, 'other', 'zh'],
  [/pali/, 'other', 'Pi-Ltn'],
  [/english|translation|rendering|^term$/, 'english'],
];

const SAMPLE_CHARS = 80;

/** The first three values of a column, each clipped to one short line. */
const samplesOf = (table: Table, i: number) =>
  table.rows
    .map((r) => r.cells[i])
    .filter(Boolean)
    .slice(0, 3)
    .map((s) => {
      const line = s.replace(/\s+/g, ' ');
      return line.length > SAMPLE_CHARS
        ? `${line.slice(0, SAMPLE_CHARS)}…`
        : line;
    });

/** A proposed mapping from the headers and the first values of each column. */
export function proposeMapping(table: Table): Mapping {
  const taken = new Set<Field>();
  const columns = table.headers.map((header, i): ColumnMapping => {
    const samples = samplesOf(table, i);
    const key = removeDiacritics(header)
      .toLowerCase()
      .replace(/[^a-z ]+/g, ' ')
      .trim();
    for (const [pattern, to, language] of RULES) {
      if (!pattern.test(key)) continue;
      const field = typeof to === 'function' ? to(samples) : to;
      if (SINGLE.includes(field) && taken.has(field)) break;
      taken.add(field);
      return {
        column: i + 1,
        header,
        field,
        ...(language ? { language } : {}),
        samples,
      };
    }
    return { column: i + 1, header, field: null, samples };
  });
  return { columns, marks: {} };
}

/**
 * Check a mapping against the table it maps: each column once with its
 * header, known fields, one English column, Tibetan or Wylie, and at most
 * one column per single field. Throws with every problem found.
 */
export function checkMapping(mapping: Mapping, table: Table): Mapping {
  const errors: string[] = [];
  const columns = mapping.columns ?? [];
  const seen = new Set<number>();
  const count = new Map<Field, number>();
  for (const c of columns) {
    const header = table.headers[c.column - 1];
    if (header === undefined) {
      errors.push(`Column ${c.column} is not in the table.`);
      continue;
    }
    if (seen.has(c.column)) errors.push(`Column ${c.column} is mapped twice.`);
    seen.add(c.column);
    if (c.header !== undefined && c.header !== header)
      errors.push(
        `Column ${c.column} is "${header}" in the table, not "${c.header}".`,
      );
    if (c.field === null) continue;
    if (!FIELDS.includes(c.field)) {
      errors.push(
        `Column ${c.column}: "${c.field}" is not a field (${FIELDS.join(', ')}).`,
      );
      continue;
    }
    if (c.field === 'other' && !c.language)
      errors.push(`Column ${c.column} maps to other: give its language.`);
    count.set(c.field, (count.get(c.field) ?? 0) + 1);
  }
  for (const field of SINGLE)
    if ((count.get(field) ?? 0) > 1)
      errors.push(`More than one column maps to ${field}.`);
  if (!count.get('english')) errors.push('No column maps to english.');
  if (!count.get('tibetan') && !count.get('wylie'))
    errors.push('No column maps to tibetan or wylie.');
  for (const [mark, value] of Object.entries(mapping.marks ?? {}))
    if (!ATTESTATIONS.includes(value))
      errors.push(`Mark "${mark}": "${value}" is not an attestation.`);
  if (errors.length) throw new Error(errors.join('\n'));
  const all = table.headers.map(
    (header, i): ColumnMapping =>
      columns.find((c) => c.column === i + 1) ?? {
        column: i + 1,
        header,
        field: null,
      },
  );
  return { columns: all, marks: mapping.marks ?? {} };
}
