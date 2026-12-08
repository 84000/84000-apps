import type { Comparison, EntryRef, RowResult } from './compare';

/** What a table can't say about a new entry, and what it gets instead. */
export const NEW_DEFAULTS =
  "A table gives no matching mode or definition rend, so new entries get the defaults: matching mode `match`, and rend `incompatibleWithStandard` (the entry's own definition) when the row has a definition, `overrideWithStandard` (the authority's) when it has none.";

/** How a Wylie name without its Tibetan script is written. */
export const SCRIPT_FROM_WYLIE =
  'A Wylie name the table gives without its Tibetan script is written with the script spelled from the Wylie; a row whose Wylie the script would not give back exactly is flagged instead.';

/** What an update leaves as it is. */
export const UPDATE_KEEPS =
  'Updates change only names and definitions; each entry keeps its matching mode and definition rend.';

const names = (r: { english: string | null; wylie: string[] }) =>
  [r.english ?? '(no English)', ...r.wylie.map((w) => `*${w}*`)].join(' · ');

const entry = (e: EntryRef) =>
  `${e.anchor ?? e.uuid}${e.english ? ` ${e.english}` : ''}`;

const line = (r: RowResult, detail: string) =>
  `- Row ${r.row}: ${names(r)}${detail ? ` — ${detail}` : ''}`;

/** A row to be written, with its warnings beside it so they are read before approval. */
const written = (r: RowResult, detail: string) =>
  line(
    r,
    [detail, ...r.warnings.map((w) => `**warning**: ${w}`)]
      .filter(Boolean)
      .join('; '),
  );

/**
 * The import report, before anything is written: flagged rows first with
 * their reasons, then the counts of new, updated and unchanged rows, then
 * each new and updated row, and the entries the table leaves out.
 */
export function renderReport(comparison: Comparison, title: string): string {
  const { rows, missing, summary } = comparison;
  const of = (s: RowResult['status']) => rows.filter((r) => r.status === s);
  const out: string[] = [`# Glossary import: ${title}`, ''];
  out.push(`## Flagged rows (${summary.flagged}): not written`, '');
  for (const r of of('flagged')) out.push(line(r, r.reasons.join('; ')));
  if (!summary.flagged) out.push('None.');
  out.push('', '## Counts', '');
  out.push(`- New: ${summary.new}`);
  out.push(`- Updated: ${summary.update}`);
  out.push(`- Unchanged: ${summary.unchanged}`);
  out.push(`- In the glossary, not in the table: ${summary.missing}`);
  const shown = rows.filter((r) => r.authorityDefinition).length;
  if (shown)
    out.push(
      '',
      `${shown} matched entries show their authority's definition (rend \`overrideWithStandard\`), so the table's definitions are not written to them.`,
    );
  if (summary.new || summary.update) out.push('', SCRIPT_FROM_WYLIE);
  out.push('', `## New (${summary.new})`, '');
  if (summary.new) out.push(NEW_DEFAULTS, '');
  for (const r of of('new')) out.push(written(r, ''));
  if (!summary.new) out.push('None.');
  out.push('', `## Updates (${summary.update})`, '');
  if (summary.update) out.push(UPDATE_KEEPS, '');
  for (const r of of('update'))
    out.push(
      written(
        r,
        `${r.entry ? entry(r.entry) : ''}: ${(r.changes ?? []).join('; ')}`,
      ),
    );
  if (!summary.update) out.push('None.');
  out.push(
    '',
    `## In the glossary, not in the table (${summary.missing}): kept, not deleted`,
    '',
  );
  for (const e of missing)
    out.push(
      `- ${entry(e)}${e.wylie.length ? ` · *${e.wylie.join(', ')}*` : ''}`,
    );
  if (!summary.missing) out.push('None.');
  const warned = rows.filter(
    (r) => r.warnings.length && r.status !== 'new' && r.status !== 'update',
  );
  if (warned.length) {
    out.push('', `## Other warnings (${warned.length} rows)`, '');
    for (const r of warned) out.push(line(r, r.warnings.join('; ')));
  }
  return `${out.join('\n')}\n`;
}
