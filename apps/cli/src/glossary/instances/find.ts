import { resolve } from 'node:path';
import {
  findGlossaryInstances,
  type GlossaryInstanceCandidate,
  type GlossaryInstanceSummary,
  type GlossaryInstanceTerm,
} from '@eightyfourthousand/data-access/ops';
import { readRejections, rejectionsPath } from './rejections';
import { readInstanceSnapshot } from './snapshot';

/** A glossary entry, as `raw/glossary.jsonl` holds it: what matching reads. */
export type Term = GlossaryInstanceTerm;

/** One proposed instance: a use of an entry's name in a passage. */
export type Candidate = GlossaryInstanceCandidate;

/** `find`'s summary, with the snapshot and rejections file it read. */
export type Summary = Omit<GlossaryInstanceSummary, 'rejections'> & {
  snapshot: string;
  rejections: GlossaryInstanceSummary['rejections'] & { file: string };
};

export interface FindOptions {
  /** Terms with more candidates than this get the `many-hits` flag. */
  many: number;
  /** Run on the entry with this anchor only. */
  only?: string;
  /** The rejections file, when not the work's own. */
  rejections?: string;
}

/**
 * Every use of a glossary entry's names in an unpacked work snapshot that is
 * not already linked, sheltered or rejected, as proposed instances.
 */
export function findInstances(
  snap: string,
  options: FindOptions,
): { candidates: Candidate[]; summary: Summary } {
  const { many, only } = options;
  const { terms, passages, instances, annotations } =
    readInstanceSnapshot<Term>(snap);
  const term = only ? terms.find((t) => t.anchor === only) : undefined;
  if (only && !term) throw new Error(`No term ${only} in ${snap}`);

  const file = rejectionsPath(snap, options.rejections);
  const { candidates, summary } = findGlossaryInstances(
    {
      terms,
      passages,
      annotations: [
        ...instances.map(({ passage, start, end, glossary }) => ({
          passage,
          type: 'glossary-instance',
          start,
          end,
          glossary,
        })),
        ...annotations,
      ],
      rejections: readRejections(file),
    },
    { many, ...(term ? { only: [term.uuid] } : {}) },
  );
  return {
    candidates,
    summary: {
      snapshot: resolve(snap),
      ...summary,
      rejections: { file, ...summary.rejections },
    },
  };
}
