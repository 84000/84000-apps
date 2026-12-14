import type { DataClient, TohokuCatalogEntry } from './types';
import { SESSIONS_BUCKET, sessionPath, sessionToh } from './sessions';
import { listFolders } from './storage-archive';
import {
  isFindingsIndexName,
  isVerdictsFileName,
  verdictsFilenameFor,
} from './stage2-findings';
import {
  listStage2Files,
  readStage2Index,
  readVerdictsFile,
} from './stage2-verdicts';
import type {
  Stage2Index,
  Stage2Verdict,
  Stage2VerdictValue,
} from './stage2-verdicts';

export const NO_VERDICT = 'no verdict';

/** Whether a verdict was given against the index as it is now. */
export type Stage2VerdictReference = 'current' | 'earlier revision';

export type Stage2VerdictCount = {
  category: string;
  confidence: string;
  verdict: Stage2VerdictValue | typeof NO_VERDICT;
  count: number;
};

/** A work's place in a count, or why it has none. */
export type Stage2Unreadable = { toh: string; file: string; error: string };

export type Stage2ReportVerdicts = {
  findingsIndex: string;
  verdictsFile: string;
  indexRevision: string;
  /** Findings in the current index. */
  findings: number;
  /** Findings in the current index with a verdict against it. */
  withVerdict: number;
  earlierRevisionVerdicts: number;
  verdicts: (Stage2Verdict & { refersTo: Stage2VerdictReference })[];
  counts: Stage2VerdictCount[];
  earlierRevisionCounts: Stage2VerdictCount[];
};

const tally = (
  rows: {
    category: string;
    confidence: string;
    verdict: string;
    count?: number;
  }[],
): Stage2VerdictCount[] => {
  const counts = new Map<string, Stage2VerdictCount>();
  for (const row of rows) {
    const key = `${row.category}\u0000${row.confidence}\u0000${row.verdict}`;
    const count = counts.get(key) ?? {
      category: row.category,
      confidence: row.confidence,
      verdict: row.verdict as Stage2VerdictCount['verdict'],
      count: 0,
    };
    count.count += row.count ?? 1;
    counts.set(key, count);
  }
  return [...counts.values()].sort(
    (a, b) =>
      a.category.localeCompare(b.category) ||
      a.confidence.localeCompare(b.confidence) ||
      a.verdict.localeCompare(b.verdict),
  );
};

/** Adds counts of the same category, confidence and verdict together. */
const mergeVerdictCounts = (lists: Stage2VerdictCount[][]) =>
  tally(lists.flat());

/**
 * Labels each stored verdict against the current index and counts the index's
 * findings by verdict. A verdict given against another revision of the index
 * is never matched to the current item of the same number.
 */
const summarize = (
  index: Stage2Index,
  verdictsFile: string,
  verdicts: Stage2Verdict[],
): Stage2ReportVerdicts => {
  const labelled = verdicts.map((v) => ({
    ...v,
    refersTo: (v.indexRevision === index.revision
      ? 'current'
      : 'earlier revision') as Stage2VerdictReference,
  }));
  const current = new Map(
    labelled
      .filter((v) => v.refersTo === 'current')
      .map((v) => [`${v.section.toLowerCase()}\u0000${v.item}`, v]),
  );
  const earlier = labelled.filter((v) => v.refersTo === 'earlier revision');

  const rows = index.findings.map((finding) => ({
    category: finding.category,
    confidence: finding.confidence,
    verdict:
      current.get(`${finding.section.toLowerCase()}\u0000${finding.item}`)
        ?.verdict ?? NO_VERDICT,
  }));

  return {
    findingsIndex: index.findingsIndex,
    verdictsFile,
    indexRevision: index.revision,
    findings: index.findings.length,
    withVerdict: rows.filter((row) => row.verdict !== NO_VERDICT).length,
    earlierRevisionVerdicts: earlier.length,
    verdicts: labelled,
    counts: tally(rows),
    earlierRevisionCounts: tally(earlier),
  };
};

/** One findings index and its verdicts, or the reason they can't be read. */
const readReport = async ({
  client,
  toh,
  findingsIndex,
}: {
  client: DataClient;
  toh: TohokuCatalogEntry;
  findingsIndex: string;
}): Promise<{
  report?: Stage2ReportVerdicts;
  unreadable?: Stage2Unreadable;
}> => {
  const [indexRead, verdictsRead] = await Promise.all([
    readStage2Index({ client, toh, findingsIndex }),
    readVerdictsFile({ client, toh, findingsIndex }),
  ]);
  if (!verdictsRead.file) {
    return {
      unreadable: {
        toh,
        file: verdictsRead.path,
        error: verdictsRead.error ?? 'unreadable',
      },
    };
  }
  if (!indexRead.index) {
    return {
      unreadable: {
        toh,
        file: sessionPath({ toh, stage: 'stage2', filename: findingsIndex }),
        error: `the findings index cannot be read: ${indexRead.error}`,
      },
    };
  }
  return {
    report: summarize(
      indexRead.index,
      verdictsRead.path,
      verdictsRead.file.verdicts,
    ),
  };
};

/** Verdicts files in a folder whose findings index is not there. */
const orphanedVerdicts = (toh: string, filenames: string[]) =>
  filenames
    .filter(
      (name) =>
        isVerdictsFileName(name) &&
        !filenames.some(
          (index) =>
            isFindingsIndexName(index) && verdictsFilenameFor(index) === name,
        ),
    )
    .map(
      (name): Stage2Unreadable => ({
        toh,
        file: `${toh}/stage2/${name}`,
        error: 'its findings index is not saved',
      }),
    );

/** One work's Stage 2 verdicts, labelled against its current findings index. */
export const readWorkStage2Verdicts = async ({
  client,
  toh,
}: {
  client: DataClient;
  toh: TohokuCatalogEntry;
}): Promise<{
  reports?: Stage2ReportVerdicts[];
  unreadable?: Stage2Unreadable[];
  error?: string;
}> => {
  const { filenames, error } = await listStage2Files({ client, toh });
  if (!filenames) return { error };

  const reads = await Promise.all(
    filenames
      .filter(isFindingsIndexName)
      .map((findingsIndex) => readReport({ client, toh, findingsIndex })),
  );
  return {
    reports: reads.flatMap((read) => (read.report ? [read.report] : [])),
    unreadable: [
      ...reads.flatMap((read) => (read.unreadable ? [read.unreadable] : [])),
      ...orphanedVerdicts(toh, filenames),
    ],
  };
};

export type Stage2VerdictTotals = {
  counts: Stage2VerdictCount[];
  earlierRevisionCounts: Stage2VerdictCount[];
  works: {
    toh: string;
    findingsIndex: string;
    findings: number;
    withVerdict: number;
    earlierRevisionVerdicts: number;
  }[];
  worksWithoutVerdicts: number;
  unreadable: Stage2Unreadable[];
};

/** Works whose folders are read at once while counting. */
const COUNT_CONCURRENCY = 8;

const mapLimited = async <T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> => {
  const results: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, worker),
  );
  return results;
};

/**
 * Verdict counts across every work with a verdicts file, by category,
 * confidence and verdict. A judged work's findings with no current verdict
 * count as `no verdict`; works with an index and no verdicts file are only
 * counted, from the listing. A work that can't be read is listed as unreadable
 * rather than failing the count. One listing of the bucket root, one per work
 * folder, and two downloads per judged work.
 */
export const countStage2Verdicts = async ({
  client,
}: {
  client: DataClient;
}): Promise<{ totals?: Stage2VerdictTotals; error?: string }> => {
  const folders = await listFolders({ client, bucket: SESSIONS_BUCKET });
  if (!folders) return { error: 'Could not list the session documents.' };
  const tohs = folders.filter((name) => sessionToh(name) === name);

  const perWork = await mapLimited(tohs, COUNT_CONCURRENCY, async (toh) => {
    const work = toh as TohokuCatalogEntry;
    const { filenames, error } = await listStage2Files({ client, toh: work });
    if (!filenames) {
      return {
        reports: [],
        unreadable: [{ toh, file: `${toh}/stage2`, error: error ?? '' }],
        withoutVerdicts: 0,
      };
    }
    const indexes = filenames.filter(isFindingsIndexName);
    const judged = indexes.filter((index) =>
      filenames.includes(verdictsFilenameFor(index)),
    );
    const reads = await Promise.all(
      judged.map((findingsIndex) =>
        readReport({ client, toh: work, findingsIndex }),
      ),
    );
    return {
      reports: reads.flatMap((read) =>
        read.report ? [{ toh, report: read.report }] : [],
      ),
      unreadable: [
        ...reads.flatMap((read) => (read.unreadable ? [read.unreadable] : [])),
        ...orphanedVerdicts(toh, filenames),
      ],
      withoutVerdicts: indexes.length - judged.length,
    };
  });

  const reports = perWork.flatMap((work) => work.reports);
  return {
    totals: {
      counts: mergeVerdictCounts(reports.map((r) => r.report.counts)),
      earlierRevisionCounts: mergeVerdictCounts(
        reports.map((r) => r.report.earlierRevisionCounts),
      ),
      works: reports.map(({ toh, report }) => ({
        toh,
        findingsIndex: report.findingsIndex,
        findings: report.findings,
        withVerdict: report.withVerdict,
        earlierRevisionVerdicts: report.earlierRevisionVerdicts,
      })),
      worksWithoutVerdicts: perWork.reduce(
        (sum, work) => sum + work.withoutVerdicts,
        0,
      ),
      unreadable: perWork.flatMap((work) => work.unreadable),
    },
  };
};
