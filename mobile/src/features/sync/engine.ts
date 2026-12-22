import type { ScanInput, SyncResult } from '@cpm/shared';
import { ApiError, isApiError } from '@/lib/api/api-error';
import type { QueueItem, QueuePatch, QueueStore } from './types';

/** What the engine needs from the network. The app wires these to the real API client. */
export interface SyncApi {
  syncScans(scans: ScanInput[]): Promise<{ results: SyncResult[]; serverTime: string }>;
  uploadPhoto(scanId: string, photoPath: string): Promise<void>;
}

export interface PhotoFiles {
  remove(path: string): Promise<void>;
}

export interface SyncEngineDeps {
  queue: QueueStore;
  api: SyncApi;
  photos: PhotoFiles;
  /** The signed-in user. Only their items are sent (OFFLINE §9). */
  currentUserId: () => string | null;
  now?: () => number;
  random?: () => number;
  /** Called after every change, so screens can refresh their view of the queue. */
  onChange?: () => void;
  /** Told about an unexpected failure of a run (a storage error, a bug). The app logs it. */
  onError?: (message: string, error: unknown) => void;
}

export interface SyncReport {
  sent: number;
  created: number;
  duplicates: number;
  rejected: number;
  photosUploaded: number;
  /** Why the run stopped early, if it did. */
  stopped: 'offline' | 'session' | 'forbidden' | 'error' | null;
}

export const BATCH_SIZE = 100;
const BASE_DELAY_MS = 5_000;
const MAX_DELAY_MS = 15 * 60_000;
const KEEP_SYNCED_MS = 7 * 24 * 60 * 60_000;
/** A draft older than this at start-up was interrupted (app killed on the checklist step). */
export const DRAFT_RECOVERY_MS = 10 * 60_000;

/** Backoff: min(5 s · 2^attempts, 15 min) ± 20 % jitter (OFFLINE §4.1). */
export function backoffDelay(attempts: number, random: () => number = Math.random): number {
  const base = Math.min(BASE_DELAY_MS * 2 ** attempts, MAX_DELAY_MS);
  const jitter = 1 + (random() * 0.4 - 0.2);
  return Math.round(base * jitter);
}

/** Server rejections that won't change on a retry (domain errors). */
function isPermanent(code: string): boolean {
  return code !== 'INTERNAL_ERROR' && code !== 'SERVICE_UNAVAILABLE' && code !== 'RATE_LIMITED';
}

export function toScanInput(item: QueueItem): ScanInput {
  return {
    scanId: item.scanId,
    qrToken: item.qrToken,
    scannedAt: item.scannedAt,
    ...(item.clientClockOffsetMs !== null ? { clientClockOffsetMs: item.clientClockOffsetMs } : {}),
    ...(item.checklist && item.checklist.length > 0 ? { checklist: item.checklist } : {}),
    ...(item.checklistVersion !== null ? { checklistVersion: item.checklistVersion } : {}),
  };
}

/**
 * Sends the offline queue (OFFLINE_SYNC_DESIGN §5). Guarantees:
 * - single-flight: concurrent triggers share one run, and a trigger during a run causes one more run;
 * - the scanId of an item never changes, so a retry after a lost answer is a duplicate, never a
 *   second cleaning (the server is idempotent on scanId);
 * - one bad item never blocks the others; permanent failures are not retried in a loop;
 * - photos go up only after their scan exists on the server.
 */
export class SyncEngine {
  private running: Promise<SyncReport> | null = null;
  private rerunRequested = false;
  private readonly now: () => number;
  private readonly random: () => number;

  constructor(private readonly deps: SyncEngineDeps) {
    this.now = deps.now ?? Date.now;
    this.random = deps.random ?? Math.random;
  }

  /** Makes the queue consistent after a restart. Call once before the first run. */
  async recover(): Promise<void> {
    await this.deps.queue.recover(this.now() - DRAFT_RECOVERY_MS);
    this.deps.onChange?.();
  }

  /** Runs a sync, or joins the one in progress (and asks it to run once more). */
  run(): Promise<SyncReport> {
    if (this.running) {
      this.rerunRequested = true;
      return this.running;
    }
    this.running = this.loop().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  /** "Sync now": ignore the backoff of every pending item of this user, then run. */
  async syncNow(): Promise<SyncReport> {
    const userId = this.deps.currentUserId();
    if (userId) {
      const pending = (await this.deps.queue.list(userId)).filter((item) => item.status === 'pending' || item.photoStatus === 'pending');
      await this.deps.queue.updateMany(pending.map((item) => ({ scanId: item.scanId, patch: { nextAttemptAt: 0, photoNextAttemptAt: 0 } })));
    }
    return this.run();
  }

  /** Removes a rejected item and its photo (the user dismissed it, Q-14). */
  async dismiss(scanId: string): Promise<void> {
    const item = await this.deps.queue.get(scanId);
    if (!item || item.status !== 'rejected') return;
    if (item.photoPath) await this.deps.photos.remove(item.photoPath);
    await this.deps.queue.remove(scanId);
    this.deps.onChange?.();
  }

  /** Never rejects: an unexpected failure ends the run with stopped = 'error'. */
  private async loop(): Promise<SyncReport> {
    const report: SyncReport = { sent: 0, created: 0, duplicates: 0, rejected: 0, photosUploaded: 0, stopped: null };
    try {
      do {
        this.rerunRequested = false;
        await this.cycle(report);
      } while (this.rerunRequested && report.stopped === null);
    } catch (error: unknown) {
      report.stopped = 'error';
      this.deps.onError?.('sync run failed', error);
      // Items of this run must not stay 'syncing' (or 'uploading') until the next app start.
      // created_at < 0 matches no draft, so drafts on the checklist step are left alone.
      try {
        await this.deps.queue.recover(0);
      } catch (recoverError: unknown) {
        this.deps.onError?.('resetting the queue after a failed run failed; the next start will do it', recoverError);
      }
      this.deps.onChange?.();
    }
    return report;
  }

  private async cycle(report: SyncReport): Promise<void> {
    const userId = this.deps.currentUserId();
    if (!userId) return;

    // 1) Scans, in batches, oldest first.
    for (;;) {
      const batch = await this.deps.queue.due(userId, this.now(), BATCH_SIZE);
      if (batch.length === 0) break;
      const ok = await this.sendBatch(batch, report);
      if (!ok || batch.length < BATCH_SIZE) break;
    }

    // 2) Photos of synced scans (only while the session and network are usable).
    if (report.stopped === null) await this.uploadPhotos(userId, report);

    // 3) Housekeeping: synced items older than 7 days, with their files.
    for (const old of await this.deps.queue.syncedBefore(this.now() - KEEP_SYNCED_MS)) {
      if (old.photoPath) await this.deps.photos.remove(old.photoPath);
      await this.deps.queue.remove(old.scanId);
    }
    this.deps.onChange?.();
  }

  /** Returns false when the run must stop (offline, session lost, forbidden). */
  private async sendBatch(batch: QueueItem[], report: SyncReport): Promise<boolean> {
    await this.deps.queue.updateMany(batch.map((item) => ({ scanId: item.scanId, patch: { status: 'syncing' } })));
    this.deps.onChange?.();

    let outcome: { results: SyncResult[] };
    try {
      outcome = await this.deps.api.syncScans(batch.map(toScanInput));
      report.sent += batch.length;
    } catch (error: unknown) {
      await this.handleBatchFailure(batch, error, report);
      return false;
    }

    const byId = new Map<string, SyncResult>();
    for (const result of outcome.results) if (!byId.has(result.scanId)) byId.set(result.scanId, result);

    const updates = batch.map((item): { scanId: string; patch: QueuePatch } => {
      const result = byId.get(item.scanId);
      if (!result) {
        // Not in the answer (shouldn't happen): try again later, never assume success.
        return { scanId: item.scanId, patch: this.retryPatch(item, 'INTERNAL_ERROR', 'No result for this scan') };
      }
      if (result.result === 'rejected') {
        if (isPermanent(result.error.code)) {
          report.rejected += 1;
          return {
            scanId: item.scanId,
            patch: { status: 'rejected', qrToken: '', lastErrorCode: result.error.code, lastErrorMessage: result.error.message },
          };
        }
        return { scanId: item.scanId, patch: this.retryPatch(item, result.error.code, result.error.message) };
      }
      if (result.result === 'created') report.created += 1;
      else report.duplicates += 1;
      return {
        scanId: item.scanId,
        patch: {
          status: 'synced',
          qrToken: '',
          serverResult: result.result,
          serverSyncedAt: result.scan.syncedAt,
          serverWithinWindow: result.scan.withinWindow,
          photoStatus: item.photoPath ? 'pending' : 'none',
          photoNextAttemptAt: 0,
          lastErrorCode: null,
          lastErrorMessage: null,
        },
      };
    });
    await this.deps.queue.updateMany(updates);
    return true;
  }

  private async handleBatchFailure(batch: QueueItem[], error: unknown, report: SyncReport): Promise<void> {
    const api = isApiError(error) ? error : new ApiError(0, 'NETWORK_ERROR', error instanceof Error ? error.message : 'Sync failed');

    if (api.status === 401) {
      // The client already tried one refresh and signed the user out. Keep everything pending.
      report.stopped = 'session';
      await this.deps.queue.updateMany(batch.map((item) => ({ scanId: item.scanId, patch: { status: 'pending' } })));
      return;
    }
    if (api.status === 403) {
      report.stopped = 'forbidden';
      await this.deps.queue.updateMany(
        batch.map((item) => ({ scanId: item.scanId, patch: { status: 'pending', lastErrorCode: api.code, lastErrorMessage: api.message } })),
      );
      return;
    }
    report.stopped = api.status === 0 ? 'offline' : 'error';
    // Retryable or not, a whole-request failure says nothing about one item: back off and try again.
    await this.deps.queue.updateMany(batch.map((item) => ({ scanId: item.scanId, patch: this.retryPatch(item, api.code, api.message) })));
  }

  private retryPatch(item: QueueItem, code: string, message: string): QueuePatch {
    return {
      status: 'pending',
      attempts: item.attempts + 1,
      nextAttemptAt: this.now() + backoffDelay(item.attempts, this.random),
      lastErrorCode: code,
      lastErrorMessage: message,
    };
  }

  private async uploadPhotos(userId: string, report: SyncReport): Promise<void> {
    for (const item of await this.deps.queue.photosDue(userId, this.now())) {
      if (!item.photoPath) {
        await this.deps.queue.update(item.scanId, { photoStatus: 'none' });
        continue;
      }
      await this.deps.queue.update(item.scanId, { photoStatus: 'uploading' });
      try {
        await this.deps.api.uploadPhoto(item.scanId, item.photoPath);
        await this.photoDone(item, report);
      } catch (error: unknown) {
        if (isApiError(error) && error.code === 'PHOTO_ALREADY_ATTACHED') {
          // A retry after a lost answer: the server already has it.
          await this.photoDone(item, report);
          continue;
        }
        if (isApiError(error) && error.status === 401) {
          await this.deps.queue.update(item.scanId, { photoStatus: 'pending' });
          report.stopped = 'session';
          return;
        }
        if (isApiError(error) && error.retryable) {
          await this.deps.queue.update(item.scanId, {
            photoStatus: 'pending',
            photoAttempts: item.photoAttempts + 1,
            photoNextAttemptAt: this.now() + backoffDelay(item.photoAttempts, this.random),
            lastErrorCode: error.code,
            lastErrorMessage: error.message,
          });
          if (error.status === 0) {
            report.stopped = 'offline';
            return;
          }
          continue;
        }
        // Permanent (too large, wrong type, scan gone) or the local file is unreadable.
        await this.deps.queue.update(item.scanId, {
          photoStatus: 'failed',
          lastErrorCode: isApiError(error) ? error.code : 'PHOTO_UNREADABLE',
          lastErrorMessage: error instanceof Error ? error.message : 'The photo could not be uploaded',
        });
      }
    }
  }

  private async photoDone(item: QueueItem, report: SyncReport): Promise<void> {
    report.photosUploaded += 1;
    await this.deps.queue.update(item.scanId, { photoStatus: 'uploaded', photoPath: null, lastErrorCode: null, lastErrorMessage: null });
    if (item.photoPath) await this.deps.photos.remove(item.photoPath);
  }
}
