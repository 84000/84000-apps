import {
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

/**
 * A dry run reports each entry before and after, with the names rows it
 * touches. Measured on the local stack, a call's result came to at most
 * about this overhead, plus a fixed amount per op and a multiple of the
 * ops' own characters; the estimate errs high.
 */
export const RESULT_PER_CALL = 2_600;
export const RESULT_PER_OP = 1_200;
export const RESULT_PER_OP_CHAR = 3;

export interface BatchLimits {
  /** Most ops in one call. */
  maxOps: number;
  /** Most characters a call's dry run should come to, by estimate. */
  maxChars: number;
}

/** A batch of ops for one `apply-work-edits` call, with what each op writes. */
export interface Batch<K = number> {
  ops: unknown[];
  rows: K[];
  /** Estimated characters of the dry run's result. */
  estimate: number;
}

/**
 * `planned` ops in input order, in batches: one closes at `maxOps` ops or
 * when its dry run would pass `maxChars`. A batch whose one op is past
 * `maxChars` stays alone; `oversized` lists them, counted from 1. An op's
 * `chars` stands for its own length where the dry run reports more than the
 * op holds.
 */
export function packBatches<K>(
  planned: readonly { row: K; op: unknown; chars?: number }[],
  limits: BatchLimits,
): { batches: Batch<K>[]; oversized: number[] } {
  const batches: Batch<K>[] = [];
  let current: Batch<K> = { ops: [], rows: [], estimate: RESULT_PER_CALL };
  for (const { row, op, chars } of planned) {
    const size =
      RESULT_PER_OP + (chars ?? JSON.stringify(op).length) * RESULT_PER_OP_CHAR;
    if (
      current.ops.length > 0 &&
      (current.ops.length >= limits.maxOps ||
        current.estimate + size > limits.maxChars)
    ) {
      batches.push(current);
      current = { ops: [], rows: [], estimate: RESULT_PER_CALL };
    }
    current.ops.push(op);
    current.rows.push(row);
    current.estimate += size;
  }
  if (current.ops.length) batches.push(current);
  const oversized = batches.flatMap((b, i) =>
    b.estimate > limits.maxChars ? [i + 1] : [],
  );
  return { batches, oversized };
}

/**
 * Writes `<out>/ops-001.json` and so on, one per body, after removing the
 * batch files of an earlier run, which would be read as this run's. Returns
 * the file names.
 */
export function writeBatchFiles(out: string, bodies: unknown[]): string[] {
  clearBatchFiles(out);
  mkdirSync(out, { recursive: true });
  return bodies.map((body, i) => {
    const name = `ops-${String(i + 1).padStart(3, '0')}.json`;
    writeFileSync(join(out, name), `${JSON.stringify(body, null, 2)}\n`);
    return name;
  });
}

/** Removes the batch files of an earlier run from `out`, if it exists. */
export function clearBatchFiles(out: string) {
  if (!existsSync(out)) return;
  for (const f of readdirSync(out))
    if (/^ops-\d+\.json$/.test(f)) rmSync(join(out, f));
}
