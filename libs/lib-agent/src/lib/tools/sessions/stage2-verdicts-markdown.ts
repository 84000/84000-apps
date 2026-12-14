import type {
  Stage2ReportVerdicts,
  Stage2Unreadable,
  Stage2VerdictCount,
  Stage2VerdictTotals,
} from '@eightyfourthousand/data-access';

/** Free text in one table cell: one line, no column breaks. */
const cell = (text: string) =>
  text.replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim() || '—';

const table = (header: string[], rows: string[][]) =>
  [
    `| ${header.join(' | ')} |`,
    `| ${header.map(() => '---').join(' | ')} |`,
    ...rows.map((row) => `| ${row.map(cell).join(' | ')} |`),
  ].join('\n');

const countsTable = (counts: Stage2VerdictCount[]) =>
  counts.length
    ? table(
        ['Category', 'Confidence', 'Verdict', 'Count'],
        counts.map((c) => [c.category, c.confidence, c.verdict, `${c.count}`]),
      )
    : 'None.';

const unreadableLines = (unreadable: Stage2Unreadable[]) =>
  unreadable.length
    ? [
        '## Unreadable',
        '',
        ...unreadable.map((u) => `- \`${u.file}\`: ${cell(u.error)}`),
        '',
      ]
    : [];

const reportSection = (report: Stage2ReportVerdicts) =>
  [
    `## ${report.findingsIndex}`,
    '',
    `${report.withVerdict} of ${report.findings} findings have a verdict on the current index; ${report.earlierRevisionVerdicts} verdicts refer to an earlier revision of it.`,
    '',
    report.verdicts.length
      ? table(
          ['Section', 'Item', 'Verdict', 'Reason', 'Refers to', 'Saved', 'By'],
          report.verdicts.map((v) => [
            v.section,
            `${v.item}`,
            v.verdict,
            v.reason ?? '',
            v.refersTo,
            v.savedAt,
            v.userUuid,
          ]),
        )
      : 'No verdicts recorded.',
  ].join('\n');

/** One work's verdicts as markdown, one section per findings index. */
export const renderWorkVerdicts = ({
  toh,
  reports,
  unreadable,
}: {
  toh: string;
  reports: Stage2ReportVerdicts[];
  unreadable: Stage2Unreadable[];
}) =>
  [
    `# Stage 2 verdicts for ${toh}`,
    '',
    ...unreadableLines(unreadable),
    reports.length
      ? reports.map(reportSection).join('\n\n')
      : 'No Stage 2 findings index is saved.',
  ].join('\n');

/** Verdict counts across works as markdown. */
export const renderVerdictTotals = (totals: Stage2VerdictTotals) =>
  [
    '# Stage 2 verdict counts',
    '',
    `${totals.works.length} findings indexes have verdicts; ${totals.worksWithoutVerdicts} have none and are not counted below.`,
    '',
    countsTable(totals.counts),
    '',
    '## Verdicts on earlier revisions of an index',
    '',
    countsTable(totals.earlierRevisionCounts),
    '',
    '## Works',
    '',
    totals.works.length
      ? table(
          ['Toh', 'Findings index', 'Findings', 'With verdict', 'Earlier'],
          totals.works.map((w) => [
            w.toh,
            w.findingsIndex,
            `${w.findings}`,
            `${w.withVerdict}`,
            `${w.earlierRevisionVerdicts}`,
          ]),
        )
      : 'None.',
    '',
    ...unreadableLines(totals.unreadable),
  ]
    .join('\n')
    .trimEnd();
