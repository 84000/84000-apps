/**
 * Direct SQL for live specs that need real concurrent transactions: `sql`
 * runs a statement as the database owner, and `HeldTx` leaves a transaction
 * open so a call made through a client has to wait on its row locks. Needs
 * DB_URL, the local Postgres (127.0.0.1) in infra, as well as the variables
 * live.fixture.ts reads; PSQL overrides the `psql` binary. Not part of the
 * published library.
 */
import { execFileSync, spawn } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';

const PSQL = process.env['PSQL'] ?? '/opt/homebrew/bin/psql';
const ARGS = ['-v', 'ON_ERROR_STOP=1', '-qAt'];

/** DB_URL, refusing anything but the local Postgres. */
const dbUrl = (): string => {
  const url = process.env['DB_URL'] ?? '';
  if (!/@(?:127\.0\.0\.1|localhost)[:/]/.test(url)) {
    throw new Error('DB_URL must be the local Postgres (127.0.0.1)');
  }
  return url;
};

/** Runs SQL as the database owner and returns its output. */
export const sql = (text: string): string =>
  execFileSync(PSQL, [dbUrl(), ...ARGS, '-c', text], {
    encoding: 'utf8',
    timeout: 30_000,
  });

export const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Whether `promise` settles within `ms`. */
export const settlesWithin = async (
  promise: PromiseLike<unknown>,
  ms: number,
): Promise<boolean> =>
  Promise.race([
    Promise.resolve(promise).then(
      () => true,
      () => true,
    ),
    sleep(ms).then(() => false),
  ]);

const open = new Set<HeldTx>();

/**
 * A psql session with a transaction left open: `begin(statements)` runs
 * `BEGIN; statements` and returns once that has run, holding whatever locks
 * it took. `commit` or `rollback` ends it; call `releaseAll` in afterEach to
 * end any a failed test left open.
 */
export class HeldTx {
  private out = '';
  private err = '';
  private exited: Promise<number | null>;

  private constructor(private child: ChildProcessWithoutNullStreams) {
    child.stdout.on('data', (d) => (this.out += String(d)));
    child.stderr.on('data', (d) => (this.err += String(d)));
    this.exited = new Promise((resolve) =>
      child.on('close', (code) => resolve(code)),
    );
    open.add(this);
  }

  static async begin(statements: string): Promise<HeldTx> {
    const child = spawn(PSQL, [dbUrl(), ...ARGS]);
    const tx = new HeldTx(child);
    child.stdin.write(`BEGIN;\n${statements};\nSELECT 'held-ready';\n`);
    const deadline = Date.now() + 10_000;
    while (!tx.out.includes('held-ready')) {
      if (child.exitCode !== null || Date.now() > deadline) {
        tx.kill();
        throw new Error(`could not hold a transaction: ${tx.err || tx.out}`);
      }
      await sleep(25);
    }
    return tx;
  }

  private async end(how: 'COMMIT' | 'ROLLBACK') {
    if (this.child.exitCode === null) {
      this.child.stdin.write(`${how};\n\\q\n`);
    }
    const code = await Promise.race([this.exited, sleep(10_000)]);
    if (code === undefined) this.kill();
    open.delete(this);
    if (code) throw new Error(`held transaction ended badly: ${this.err}`);
  }

  commit = () => this.end('COMMIT');
  rollback = () => this.end('ROLLBACK');

  kill() {
    this.child.kill('SIGKILL');
    open.delete(this);
  }

  static async releaseAll() {
    // A transaction that ends badly is killed below either way.
    await Promise.allSettled([...open].map((tx) => tx.rollback()));
    open.forEach((tx) => tx.kill());
  }
}
