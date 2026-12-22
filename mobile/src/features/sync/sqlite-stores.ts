import { checklistItemSchema } from '@cpm/shared';
import { z } from 'zod';
import type { KeyValueStore, PhotoStatus, QueueItem, QueuePatch, QueueStatus, QueueStore } from './types';

type SqlValue = string | number | null;

/** The statements the stores run. expo-sqlite's SQLiteDatabase provides them. */
export interface SqlExecutor {
  execAsync(source: string): Promise<void>;
  runAsync(source: string, ...params: SqlValue[]): Promise<unknown>;
  getFirstAsync<T>(source: string, ...params: SqlValue[]): Promise<T | null>;
  getAllAsync<T>(source: string, ...params: SqlValue[]): Promise<T[]>;
}

/**
 * The part of expo-sqlite's SQLiteDatabase the stores use. Kept this small so that tests can run the
 * same SQL on a real SQLite engine in Node (node:sqlite) where the native module isn't available.
 */
export interface SqlDatabase extends SqlExecutor {
  withExclusiveTransactionAsync(task: (txn: SqlExecutor) => Promise<void>): Promise<void>;
}

/**
 * The on-device queue (OFFLINE_SYNC_DESIGN §2), in expo-sqlite: transactional and crash-safe.
 * Migrations use PRAGMA user_version.
 */
export async function migrate(db: SqlDatabase): Promise<void> {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const version = row?.user_version ?? 0;
  if (version < 1) {
    await db.execAsync(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS scan_queue (
        scan_id                TEXT PRIMARY KEY NOT NULL,
        user_id                TEXT NOT NULL,
        qr_token               TEXT NOT NULL,
        room_id_hint           TEXT,
        room_name_hint         TEXT,
        scanned_at             TEXT NOT NULL,
        client_clock_offset_ms INTEGER,
        checklist_json         TEXT,
        checklist_version      INTEGER,
        photo_path             TEXT,
        status                 TEXT NOT NULL DEFAULT 'pending',
        photo_status           TEXT NOT NULL DEFAULT 'none',
        attempts               INTEGER NOT NULL DEFAULT 0,
        next_attempt_at        INTEGER NOT NULL DEFAULT 0,
        photo_attempts         INTEGER NOT NULL DEFAULT 0,
        photo_next_attempt_at  INTEGER NOT NULL DEFAULT 0,
        last_error_code        TEXT,
        last_error_message     TEXT,
        server_synced_at       TEXT,
        server_result          TEXT,
        created_at             INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS scan_queue_due ON scan_queue (user_id, status, next_attempt_at);
      CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
      PRAGMA user_version = 1;
    `);
  }
  if (version < 2) {
    // D-19: keep the server's withinWindow, so a late scan is still shown as late after it synced.
    await db.execAsync(`
      ALTER TABLE scan_queue ADD COLUMN server_within_window INTEGER;
      PRAGMA user_version = 2;
    `);
  }
}

interface Row {
  scan_id: string;
  user_id: string;
  qr_token: string;
  room_id_hint: string | null;
  room_name_hint: string | null;
  scanned_at: string;
  client_clock_offset_ms: number | null;
  checklist_json: string | null;
  checklist_version: number | null;
  photo_path: string | null;
  status: string;
  photo_status: string;
  attempts: number;
  next_attempt_at: number;
  photo_attempts: number;
  photo_next_attempt_at: number;
  last_error_code: string | null;
  last_error_message: string | null;
  server_synced_at: string | null;
  server_result: string | null;
  server_within_window: number | null;
  created_at: number;
}

const checklistArray = z.array(checklistItemSchema);

function toItem(row: Row): QueueItem {
  const checklist = row.checklist_json ? checklistArray.safeParse(JSON.parse(row.checklist_json)) : null;
  return {
    scanId: row.scan_id,
    userId: row.user_id,
    qrToken: row.qr_token,
    roomIdHint: row.room_id_hint,
    roomNameHint: row.room_name_hint,
    scannedAt: row.scanned_at,
    clientClockOffsetMs: row.client_clock_offset_ms,
    checklist: checklist?.success ? checklist.data : null,
    checklistVersion: row.checklist_version,
    photoPath: row.photo_path,
    status: row.status as QueueStatus,
    photoStatus: row.photo_status as PhotoStatus,
    attempts: row.attempts,
    nextAttemptAt: row.next_attempt_at,
    photoAttempts: row.photo_attempts,
    photoNextAttemptAt: row.photo_next_attempt_at,
    lastErrorCode: row.last_error_code,
    lastErrorMessage: row.last_error_message,
    serverSyncedAt: row.server_synced_at,
    serverResult: row.server_result === 'created' || row.server_result === 'duplicate' ? row.server_result : null,
    serverWithinWindow: row.server_within_window === null || row.server_within_window === undefined ? null : row.server_within_window === 1,
    createdAt: row.created_at,
  };
}

/** Column for each patchable field. Only these names ever reach the SQL text. */
const COLUMNS: Readonly<Record<keyof QueuePatch, string>> = {
  qrToken: 'qr_token',
  roomIdHint: 'room_id_hint',
  roomNameHint: 'room_name_hint',
  scannedAt: 'scanned_at',
  clientClockOffsetMs: 'client_clock_offset_ms',
  checklist: 'checklist_json',
  checklistVersion: 'checklist_version',
  photoPath: 'photo_path',
  status: 'status',
  photoStatus: 'photo_status',
  attempts: 'attempts',
  nextAttemptAt: 'next_attempt_at',
  photoAttempts: 'photo_attempts',
  photoNextAttemptAt: 'photo_next_attempt_at',
  lastErrorCode: 'last_error_code',
  lastErrorMessage: 'last_error_message',
  serverSyncedAt: 'server_synced_at',
  serverResult: 'server_result',
  serverWithinWindow: 'server_within_window',
};

function patchSql(patch: QueuePatch): { set: string; values: SqlValue[] } {
  const parts: string[] = [];
  const values: SqlValue[] = [];
  for (const [field, value] of Object.entries(patch) as [keyof QueuePatch, unknown][]) {
    if (value === undefined) continue;
    parts.push(`${COLUMNS[field]} = ?`);
    if (field === 'checklist') values.push(value === null ? null : JSON.stringify(value));
    else if (typeof value === 'boolean') values.push(value ? 1 : 0);
    else values.push(value as SqlValue);
  }
  return { set: parts.join(', '), values };
}

export class SqliteQueueStore implements QueueStore {
  constructor(private readonly db: SqlDatabase) {}

  async add(item: QueueItem): Promise<void> {
    await this.db.runAsync(
      `INSERT INTO scan_queue (scan_id, user_id, qr_token, room_id_hint, room_name_hint, scanned_at, client_clock_offset_ms,
         checklist_json, checklist_version, photo_path, status, photo_status, attempts, next_attempt_at, photo_attempts,
         photo_next_attempt_at, last_error_code, last_error_message, server_synced_at, server_result, server_within_window, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      item.scanId, item.userId, item.qrToken, item.roomIdHint, item.roomNameHint, item.scannedAt, item.clientClockOffsetMs,
      item.checklist ? JSON.stringify(item.checklist) : null, item.checklistVersion, item.photoPath, item.status, item.photoStatus,
      item.attempts, item.nextAttemptAt, item.photoAttempts, item.photoNextAttemptAt, item.lastErrorCode, item.lastErrorMessage,
      item.serverSyncedAt, item.serverResult, item.serverWithinWindow === null ? null : item.serverWithinWindow ? 1 : 0, item.createdAt,
    );
  }

  async get(scanId: string): Promise<QueueItem | null> {
    const row = await this.db.getFirstAsync<Row>('SELECT * FROM scan_queue WHERE scan_id = ?', scanId);
    return row ? toItem(row) : null;
  }

  async update(scanId: string, patch: QueuePatch): Promise<void> {
    const { set, values } = patchSql(patch);
    if (!set) return;
    await this.db.runAsync(`UPDATE scan_queue SET ${set} WHERE scan_id = ?`, ...values, scanId);
  }

  async updateMany(updates: readonly { scanId: string; patch: QueuePatch }[]): Promise<void> {
    // An exclusive transaction: only these statements are part of it (expo-sqlite docs).
    await this.db.withExclusiveTransactionAsync(async (txn) => {
      for (const { scanId, patch } of updates) {
        const { set, values } = patchSql(patch);
        if (set) await txn.runAsync(`UPDATE scan_queue SET ${set} WHERE scan_id = ?`, ...values, scanId);
      }
    });
  }

  async remove(scanId: string): Promise<void> {
    await this.db.runAsync('DELETE FROM scan_queue WHERE scan_id = ?', scanId);
  }

  async list(userId: string): Promise<QueueItem[]> {
    const rows = await this.db.getAllAsync<Row>('SELECT * FROM scan_queue WHERE user_id = ? ORDER BY scanned_at DESC', userId);
    return rows.map(toItem);
  }

  async due(userId: string, now: number, limit: number): Promise<QueueItem[]> {
    const rows = await this.db.getAllAsync<Row>(
      `SELECT * FROM scan_queue WHERE user_id = ? AND status = 'pending' AND next_attempt_at <= ? ORDER BY scanned_at ASC LIMIT ?`,
      userId, now, limit,
    );
    return rows.map(toItem);
  }

  async photosDue(userId: string, now: number): Promise<QueueItem[]> {
    const rows = await this.db.getAllAsync<Row>(
      `SELECT * FROM scan_queue WHERE user_id = ? AND status = 'synced' AND photo_status = 'pending' AND photo_next_attempt_at <= ? ORDER BY scanned_at ASC`,
      userId, now,
    );
    return rows.map(toItem);
  }

  async recover(draftOlderThan: number): Promise<void> {
    await this.db.withExclusiveTransactionAsync(async (txn) => {
      await txn.runAsync(`UPDATE scan_queue SET status = 'pending' WHERE status = 'syncing'`);
      await txn.runAsync(`UPDATE scan_queue SET status = 'pending' WHERE status = 'draft' AND created_at < ?`, draftOlderThan);
      await txn.runAsync(`UPDATE scan_queue SET photo_status = 'pending' WHERE photo_status = 'uploading'`);
    });
  }

  async syncedBefore(cutoff: number): Promise<QueueItem[]> {
    const rows = await this.db.getAllAsync<Row>(
      `SELECT * FROM scan_queue WHERE status = 'synced' AND created_at < ? AND photo_status NOT IN ('pending', 'uploading')`,
      cutoff,
    );
    return rows.map(toItem);
  }
}

export class SqliteKeyValueStore implements KeyValueStore {
  constructor(private readonly db: SqlDatabase) {}

  async get(key: string): Promise<string | null> {
    const row = await this.db.getFirstAsync<{ value: string }>('SELECT value FROM kv WHERE key = ?', key);
    return row?.value ?? null;
  }

  async set(key: string, value: string): Promise<void> {
    await this.db.runAsync('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value);
  }

  async delete(key: string): Promise<void> {
    await this.db.runAsync('DELETE FROM kv WHERE key = ?', key);
  }
}
