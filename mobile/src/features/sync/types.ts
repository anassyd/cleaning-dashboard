import type { ChecklistItem } from '@cpm/shared';

/**
 * Queue states (OFFLINE_SYNC_DESIGN §4, plus `draft`):
 * - draft:    captured and saved on the device, the checklist/photo step is still open. Never sent,
 *             so a sync can't race ahead of the checklist (the first write wins on the server).
 *             A draft left behind (app killed) is promoted to pending at the next start.
 * - pending:  waiting to be sent (or to be retried after a backoff).
 * - syncing:  sent, waiting for the answer. Reset to pending at start (a crash mid-flight is safe:
 *             the server is idempotent on scanId).
 * - synced:   the server has it (created or duplicate). Kept 7 days, then purged.
 * - rejected: the server refused it for good (a domain error). Kept until dismissed.
 */
export type QueueStatus = 'draft' | 'pending' | 'syncing' | 'synced' | 'rejected';
export type PhotoStatus = 'none' | 'pending' | 'uploading' | 'uploaded' | 'failed';

export interface QueueItem {
  /** The client scan id (UUID v4). Never changes, so every retry is the same scan (idempotency). */
  scanId: string;
  userId: string;
  /** The raw token. Cleared once the scan reached a final state. */
  qrToken: string;
  roomIdHint: string | null;
  roomNameHint: string | null;
  /** Device time of the scan (ISO-8601). */
  scannedAt: string;
  clientClockOffsetMs: number | null;
  checklist: ChecklistItem[] | null;
  checklistVersion: number | null;
  photoPath: string | null;
  status: QueueStatus;
  photoStatus: PhotoStatus;
  attempts: number;
  /** Epoch ms. The item isn't sent before this (backoff). */
  nextAttemptAt: number;
  photoAttempts: number;
  photoNextAttemptAt: number;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  /** Server receipt time, once synced. */
  serverSyncedAt: string | null;
  /** The server's answer: created or duplicate. */
  serverResult: 'created' | 'duplicate' | null;
  /** The server's verdict: was the scan inside a cleaning window of the room (D-19)? Null until synced. */
  serverWithinWindow: boolean | null;
  createdAt: number;
}

export type QueuePatch = Partial<Omit<QueueItem, 'scanId' | 'userId' | 'createdAt'>>;

/** Storage of the offline queue. expo-sqlite on the phone, memory in tests. */
export interface QueueStore {
  add(item: QueueItem): Promise<void>;
  get(scanId: string): Promise<QueueItem | null>;
  update(scanId: string, patch: QueuePatch): Promise<void>;
  /** Several updates in one transaction (a sync result must not be half-applied). */
  updateMany(updates: readonly { scanId: string; patch: QueuePatch }[]): Promise<void>;
  remove(scanId: string): Promise<void>;
  /** All items of a user, newest scan first. */
  list(userId: string): Promise<QueueItem[]>;
  /** Pending items due now, oldest scan first (the order the server processes them). */
  due(userId: string, now: number, limit: number): Promise<QueueItem[]>;
  /** Synced items whose photo is waiting and due now. */
  photosDue(userId: string, now: number): Promise<QueueItem[]>;
  /** After a crash or a restart: syncing → pending, uploading → pending, stale drafts → pending. */
  recover(draftOlderThan: number): Promise<void>;
  /** Synced items older than the cut-off (to delete them and their files). */
  syncedBefore(cutoff: number): Promise<QueueItem[]>;
}

/** Small key-value storage for non-secret state (clock offset, last rooms list). */
export interface KeyValueStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}
