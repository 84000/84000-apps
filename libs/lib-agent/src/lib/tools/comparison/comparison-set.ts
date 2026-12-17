import { z } from 'zod';
import { FOLIO_SIDES } from '@eightyfourthousand/data-access';
import {
  COMPARISON_MAX_ACTIONS,
  COMPARISON_MAX_COLUMNS,
  COMPARISON_MAX_FIELDS,
  COMPARISON_MAX_ITEMS,
  COMPARISON_MAX_OPTIONS,
  COMPARISON_MIN_OPTIONS,
} from './shared';

/** One Degé folio side, addressed the way `get-translation-folios` cites it. */
export const folioReferenceSchema = z
  .strictObject({
    toh: z.string().min(1).describe('Tohoku number of the work, e.g. "toh44".'),
    volume: z
      .number()
      .int()
      .positive()
      .nullish()
      .describe('Pins the volume when the folio number recurs across volumes.'),
    folio: z.number().int().positive().describe('The 105 of F.105.b.'),
    side: z.enum(FOLIO_SIDES).describe('The b of F.105.b.'),
  })
  .describe('A Degé folio side the studio holds; the view loads its Tibetan.');

const optionSchema = z.strictObject({
  id: z.string().min(1).describe('Unique within the cell.'),
  label: z.string().nullish(),
  text: z.string(),
  note: z.string().nullish(),
});

/** A cell: exactly one of `text`, `folio` and `options`. */
const cellSchema = z
  .strictObject({
    text: z.string().nullish(),
    marks: z
      .array(z.string())
      .nullish()
      .describe('Phrases to mark wherever they occur in the text.'),
    folio: folioReferenceSchema.nullish(),
    options: z
      .array(optionSchema)
      .min(COMPARISON_MIN_OPTIONS)
      .max(COMPARISON_MAX_OPTIONS)
      .nullish()
      .describe(
        `${COMPARISON_MIN_OPTIONS} to ${COMPARISON_MAX_OPTIONS} options to choose between.`,
      ),
    label: z.string().nullish(),
  })
  .describe('Exactly one of text, folio and options.');

const columnSchema = z.strictObject({
  id: z.string().min(1),
  label: z.string(),
});

const actionSchema = z.strictObject({
  id: z.string().min(1),
  label: z.string(),
});

const itemSchema = z.strictObject({
  id: z.string().min(1).describe('Chosen by you, unique in the set.'),
  label: z.string().nullish(),
  note: z.string().nullish(),
  cells: z
    .record(z.string(), cellSchema)
    .describe('Keyed by column id; a column may be left out.'),
  fields: z
    .array(z.strictObject({ label: z.string(), value: z.string() }))
    .max(COMPARISON_MAX_FIELDS)
    .nullish(),
  suggestion: z
    .strictObject({
      action: z.string().nullish(),
      option: z.string().nullish(),
      reason: z.string().nullish(),
    })
    .nullish()
    .describe("Your suggestion; the user's decision is their own."),
});

/** The open tool's input: a comparison set, as a raw shape for the MCP SDK. */
export const comparisonSetShape = {
  title: z.string().nullish(),
  columns: z
    .array(columnSchema)
    .min(1)
    .max(COMPARISON_MAX_COLUMNS)
    .describe(`1 to ${COMPARISON_MAX_COLUMNS} columns, in display order.`),
  diff: z
    .tuple([z.string(), z.string()])
    .nullish()
    .describe('Two column ids whose texts are compared.'),
  editable: z
    .array(z.string())
    .nullish()
    .describe('Column ids whose text the user may edit.'),
  actions: z
    .array(actionSchema)
    .max(COMPARISON_MAX_ACTIONS)
    .nullish()
    .describe(`Up to ${COMPARISON_MAX_ACTIONS} actions offered on every item.`),
  items: z
    .array(itemSchema)
    .min(1)
    .max(COMPARISON_MAX_ITEMS)
    .describe(`1 to ${COMPARISON_MAX_ITEMS} items, in order.`),
};

const comparisonSetSchema = z.object(comparisonSetShape);

/** A comparison set the agent sends to the view. */
type ComparisonSetInput = z.infer<typeof comparisonSetSchema>;

/** A folio reference in a comparison set. */
export type FolioReferenceInput = z.infer<typeof folioReferenceSchema>;

type CellInput = z.infer<typeof cellSchema>;

const quoted = (id: string) => JSON.stringify(id);

const duplicates = (ids: string[]) =>
  [...new Set(ids.filter((id, index) => ids.indexOf(id) !== index))].map(
    quoted,
  );

const CELL_KINDS = ['text', 'folio', 'options'] as const;

const kindsOf = (cell: CellInput) =>
  CELL_KINDS.filter((kind) => cell[kind] !== undefined);

/** The rules within one item: its cells, options and suggestion. */
function itemProblems(
  item: ComparisonSetInput['items'][number],
  columns: Set<string>,
  actions: Set<string>,
): string[] {
  const problems: string[] = [];
  const name = `Item ${quoted(item.id)}`;
  const cells = Object.entries(item.cells);
  if (!cells.length) problems.push(`${name} has no cells.`);
  const options: string[] = [];
  for (const [columnId, cell] of cells) {
    const where = `${name}, cell ${quoted(columnId)}`;
    if (!columns.has(columnId)) {
      problems.push(`${where} is keyed by an id that is not a column.`);
    }
    const kinds = kindsOf(cell);
    if (kinds.length !== 1) {
      problems.push(
        `${where} needs exactly one of text, folio and options; it has ${kinds.length ? kinds.join(' and ') : 'none'}.`,
      );
    }
    if (cell.options) {
      const repeated = duplicates(cell.options.map(({ id }) => id));
      if (repeated.length) {
        problems.push(
          `${where} has options sharing an id: ${repeated.join(', ')}.`,
        );
      }
      options.push(...cell.options.map(({ id }) => id));
    }
  }
  if (cells.filter(([, cell]) => cell.options).length > 1) {
    problems.push(`${name} has more than one options cell.`);
  }
  const { action, option } = item.suggestion ?? {};
  if (action != null && !actions.has(action)) {
    problems.push(
      `${name} suggests action ${quoted(action)}, which the set does not declare.`,
    );
  }
  if (option != null && !options.includes(option)) {
    problems.push(
      `${name} suggests option ${quoted(option)}, which it does not have.`,
    );
  }
  return problems;
}

/** The rules the schema cannot state: unique ids and references by id. */
function ruleProblems(set: ComparisonSetInput): string[] {
  const problems: string[] = [];
  const columnIds = set.columns.map(({ id }) => id);
  const columns = new Set(columnIds);
  const actionIds = (set.actions ?? []).map(({ id }) => id);
  const repeat = (what: string, ids: string[]) => {
    const repeated = duplicates(ids);
    if (repeated.length) {
      problems.push(`${what} ids must be unique: ${repeated.join(', ')}.`);
    }
  };
  repeat('Column', columnIds);
  repeat(
    'Item',
    set.items.map(({ id }) => id),
  );
  repeat('Action', actionIds);
  if (set.diff) {
    const [a, b] = set.diff;
    if (a === b || !columns.has(a) || !columns.has(b)) {
      problems.push(
        `diff must name two different columns of the set; it names ${quoted(a)} and ${quoted(b)}.`,
      );
    }
  }
  for (const id of set.editable ?? []) {
    if (!columns.has(id)) {
      problems.push(`editable names ${quoted(id)}, which is not a column.`);
    }
  }
  const actions = new Set(actionIds);
  for (const item of set.items) {
    problems.push(...itemProblems(item, columns, actions));
  }
  return problems;
}

const issueText = (issue: z.core.$ZodIssue) =>
  issue.path.length
    ? `${issue.path.join('.')}: ${issue.message}`
    : issue.message;

/** The input with every `null` dropped, so a null optional field is absent. */
const withoutNulls = (input: unknown): unknown =>
  input === undefined
    ? input
    : JSON.parse(JSON.stringify(input), (_key, value) =>
        value === null ? undefined : value,
      );

/**
 * Validates a comparison set: its shape and limits, then the rules across
 * columns, items and cells. A `null` optional field counts as absent. Returns
 * the set, or every problem found.
 */
export function checkComparisonSet(
  input: unknown,
): { ok: true; set: ComparisonSetInput } | { ok: false; problems: string[] } {
  const parsed = comparisonSetSchema.safeParse(withoutNulls(input));
  if (!parsed.success) {
    return { ok: false, problems: parsed.error.issues.map(issueText) };
  }
  const problems = ruleProblems(parsed.data);
  return problems.length
    ? { ok: false, problems }
    : { ok: true, set: parsed.data };
}
