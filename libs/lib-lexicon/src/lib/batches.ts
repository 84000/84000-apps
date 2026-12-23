type Limits = { rows: number; bytes: number };

/**
 * Splits rows into batches that stay within both limits. A row larger than the
 * byte limit gets a batch of its own.
 */
export function* batches<T>(rows: T[], limits: Limits): Generator<T[]> {
  let batch: T[] = [];
  let bytes = 0;
  for (const row of rows) {
    const size = Buffer.byteLength(JSON.stringify(row));
    const full = batch.length === limits.rows || bytes + size > limits.bytes;
    if (batch.length > 0 && full) {
      yield batch;
      batch = [];
      bytes = 0;
    }
    batch.push(row);
    bytes += size;
  }
  if (batch.length > 0) yield batch;
}
