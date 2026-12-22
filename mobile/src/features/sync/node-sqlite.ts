import type { SqlDatabase, SqlExecutor } from './sqlite-stores';

/**
 * TESTS ONLY (never imported by the app). A real SQLite database file, through Node's built-in
 * node:sqlite, behind the same interface as expo-sqlite's SQLiteDatabase. The stores' SQL (schema,
 * migration, queries, transactions) runs on a real SQLite engine, and the file survives close/reopen,
 * which is how the tests simulate the app being killed and started again.
 *
 * Like expo-sqlite, an exclusive transaction runs on its own connection, so only its statements are
 * part of it.
 */

type SqlValue = string | number | null;

interface Statement {
  run(...params: SqlValue[]): unknown;
  get(...params: SqlValue[]): unknown;
  all(...params: SqlValue[]): unknown[];
}
interface Connection {
  exec(source: string): void;
  prepare(source: string): Statement;
  close(): void;
}
type ConnectionClass = new (path: string) => Connection;

// process.getBuiltinModule avoids Jest's module resolver, which doesn't know node:sqlite.
const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as unknown as { DatabaseSync: ConnectionClass };

/** Fault injection: throw on the Nth statement run (1-based) inside the next exclusive transaction. */
export interface Faults {
  failTransactionAtStatement: number | null;
  /** The next write outside a transaction (an update, an insert) fails, as a full or broken disk would. */
  failNextWrite: boolean;
}

function plain<T>(row: unknown): T {
  return { ...(row as object) } as T;
}

class Executor implements SqlExecutor {
  constructor(
    protected readonly connection: Connection,
    private readonly beforeStatement: () => void = () => undefined,
  ) {}

  execAsync(source: string): Promise<void> {
    this.connection.exec(source);
    return Promise.resolve();
  }

  runAsync(source: string, ...params: SqlValue[]): Promise<unknown> {
    try {
      this.beforeStatement();
      return Promise.resolve(this.connection.prepare(source).run(...params));
    } catch (error: unknown) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
  }

  getFirstAsync<T>(source: string, ...params: SqlValue[]): Promise<T | null> {
    const row = this.connection.prepare(source).get(...params);
    return Promise.resolve(row === undefined ? null : plain<T>(row));
  }

  getAllAsync<T>(source: string, ...params: SqlValue[]): Promise<T[]> {
    return Promise.resolve(this.connection.prepare(source).all(...params).map((row) => plain<T>(row)));
  }
}

export class NodeSqliteDatabase extends Executor implements SqlDatabase {
  readonly faults: Faults = { failTransactionAtStatement: null, failNextWrite: false };

  constructor(readonly path: string) {
    super(new DatabaseSync(path));
  }

  override runAsync(source: string, ...params: SqlValue[]): Promise<unknown> {
    if (this.faults.failNextWrite) {
      this.faults.failNextWrite = false;
      return Promise.reject(new Error('injected storage failure'));
    }
    return super.runAsync(source, ...params);
  }

  async withExclusiveTransactionAsync(task: (txn: SqlExecutor) => Promise<void>): Promise<void> {
    const connection = new DatabaseSync(this.path);
    const failAt = this.faults.failTransactionAtStatement;
    this.faults.failTransactionAtStatement = null;
    let count = 0;
    const txn = new Executor(connection, () => {
      count += 1;
      if (failAt !== null && count === failAt) throw new Error('injected storage failure');
    });
    try {
      connection.exec('BEGIN EXCLUSIVE');
      await task(txn);
      connection.exec('COMMIT');
    } catch (error: unknown) {
      connection.exec('ROLLBACK');
      throw error;
    } finally {
      connection.close();
    }
  }

  /** Raw access for assertions (PRAGMAs, row counts). */
  query<T>(source: string, ...params: SqlValue[]): T[] {
    return this.connection.prepare(source).all(...params).map((row) => plain<T>(row));
  }

  /** Closing without any cleanup, as when the OS kills the app. Committed data stays in the file. */
  close(): void {
    this.connection.close();
  }
}
