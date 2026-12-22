import type { ScanInput, SyncResult } from '@cpm/shared';
import { ApiError } from '@/lib/api/api-error';
import type { SyncApi } from './engine';
import type { QueueItem } from './types';

let counter = 0;

/** A queue item with sensible defaults (tests only). */
export function makeItem(overrides: Partial<QueueItem> = {}): QueueItem {
  counter += 1;
  const n = String(counter).padStart(12, '0');
  return {
    scanId: `4b6f0000-0000-4000-8000-${n}`,
    userId: 'user-1',
    qrToken: 'tokentokentokentokentoken1234567890abcd',
    roomIdHint: null,
    roomNameHint: null,
    scannedAt: new Date(Date.UTC(2026, 11, 20, 8, 0, counter)).toISOString(),
    clientClockOffsetMs: null,
    checklist: null,
    checklistVersion: null,
    photoPath: null,
    status: 'pending',
    photoStatus: 'none',
    attempts: 0,
    nextAttemptAt: 0,
    photoAttempts: 0,
    photoNextAttemptAt: 0,
    lastErrorCode: null,
    lastErrorMessage: null,
    serverSyncedAt: null,
    serverResult: null,
    serverWithinWindow: null,
    createdAt: Date.UTC(2026, 11, 20, 8, 0, counter),
    ...overrides,
  };
}

export function scanOf(input: ScanInput): Extract<SyncResult, { result: 'created' }>['scan'] {
  return {
    id: input.scanId,
    room: { id: 'room-1', name: 'Room 101', floor: 1 },
    user: { id: 'user-1', name: 'Staff' },
    scannedAt: input.scannedAt,
    syncedAt: '2026-12-20T09:00:00.000Z',
    clockSuspicious: false,
    checklist: input.checklist ?? null,
    checklistVersion: input.checklistVersion ?? null,
    photoUrl: null,
    withinWindow: true,
  };
}

/** A fake server that behaves like the real one: idempotent on scanId (first write wins). */
export class FakeServer implements SyncApi {
  readonly stored = new Map<string, ScanInput>();
  readonly batches: ScanInput[][] = [];
  readonly photos: string[] = [];
  /** Per-call scripted failures, consumed in order. */
  failNext: (Error | null)[] = [];
  rejectCodes = new Map<string, string>();
  photoFailures: Error[] = [];
  /** Simulates "the server did the work but the answer was lost". */
  loseNextAnswer = false;

  syncScans(scans: ScanInput[]): Promise<{ results: SyncResult[]; serverTime: string }> {
    this.batches.push(scans);
    const failure = this.failNext.shift();
    if (failure) return Promise.reject(failure);
    const results = scans.map((scan): SyncResult => {
      const code = this.rejectCodes.get(scan.scanId);
      if (code) return { scanId: scan.scanId, result: 'rejected', error: { statusCode: 422, error: 'Unprocessable Entity', message: code, code: code as never } };
      if (this.stored.has(scan.scanId)) return { scanId: scan.scanId, result: 'duplicate', scan: scanOf(this.stored.get(scan.scanId) as ScanInput) };
      this.stored.set(scan.scanId, scan);
      return { scanId: scan.scanId, result: 'created', scan: scanOf(scan) };
    });
    if (this.loseNextAnswer) {
      this.loseNextAnswer = false;
      return Promise.reject(new ApiError(0, 'NETWORK_ERROR', 'connection reset'));
    }
    return Promise.resolve({ results, serverTime: '2026-12-20T09:00:00.000Z' });
  }

  uploadPhoto(scanId: string): Promise<void> {
    const failure = this.photoFailures.shift();
    if (failure) return Promise.reject(failure);
    this.photos.push(scanId);
    return Promise.resolve();
  }
}
