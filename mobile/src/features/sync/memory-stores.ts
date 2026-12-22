import type { KeyValueStore, QueueItem, QueuePatch, QueueStore } from './types';

/**
 * In-memory queue with the same semantics as the SQLite store. Used by the unit tests and by the
 * integration tests that run the real sync engine against the real backend in Node.
 */
export class MemoryQueueStore implements QueueStore {
  private readonly items = new Map<string, QueueItem>();

  add(item: QueueItem): Promise<void> {
    if (this.items.has(item.scanId)) return Promise.reject(new Error(`Queue already holds ${item.scanId}`));
    this.items.set(item.scanId, { ...item });
    return Promise.resolve();
  }

  get(scanId: string): Promise<QueueItem | null> {
    const item = this.items.get(scanId);
    return Promise.resolve(item ? { ...item } : null);
  }

  update(scanId: string, patch: QueuePatch): Promise<void> {
    const item = this.items.get(scanId);
    if (item) this.items.set(scanId, { ...item, ...patch });
    return Promise.resolve();
  }

  async updateMany(updates: readonly { scanId: string; patch: QueuePatch }[]): Promise<void> {
    for (const { scanId, patch } of updates) await this.update(scanId, patch);
  }

  remove(scanId: string): Promise<void> {
    this.items.delete(scanId);
    return Promise.resolve();
  }

  list(userId: string): Promise<QueueItem[]> {
    return Promise.resolve(
      [...this.items.values()]
        .filter((item) => item.userId === userId)
        .sort((a, b) => b.scannedAt.localeCompare(a.scannedAt))
        .map((item) => ({ ...item })),
    );
  }

  due(userId: string, now: number, limit: number): Promise<QueueItem[]> {
    return Promise.resolve(
      [...this.items.values()]
        .filter((item) => item.userId === userId && item.status === 'pending' && item.nextAttemptAt <= now)
        .sort((a, b) => a.scannedAt.localeCompare(b.scannedAt))
        .slice(0, limit)
        .map((item) => ({ ...item })),
    );
  }

  photosDue(userId: string, now: number): Promise<QueueItem[]> {
    return Promise.resolve(
      [...this.items.values()]
        .filter((item) => item.userId === userId && item.status === 'synced' && item.photoStatus === 'pending' && item.photoNextAttemptAt <= now)
        .sort((a, b) => a.scannedAt.localeCompare(b.scannedAt))
        .map((item) => ({ ...item })),
    );
  }

  recover(draftOlderThan: number): Promise<void> {
    for (const [scanId, item] of this.items) {
      const status = item.status === 'syncing' || (item.status === 'draft' && item.createdAt < draftOlderThan) ? 'pending' : item.status;
      const photoStatus = item.photoStatus === 'uploading' ? 'pending' : item.photoStatus;
      this.items.set(scanId, { ...item, status, photoStatus });
    }
    return Promise.resolve();
  }

  syncedBefore(cutoff: number): Promise<QueueItem[]> {
    return Promise.resolve(
      [...this.items.values()].filter((item) => item.status === 'synced' && item.createdAt < cutoff && item.photoStatus !== 'pending' && item.photoStatus !== 'uploading'),
    );
  }
}

export class MemoryKeyValueStore implements KeyValueStore {
  private readonly values = new Map<string, string>();

  get(key: string): Promise<string | null> {
    return Promise.resolve(this.values.get(key) ?? null);
  }

  set(key: string, value: string): Promise<void> {
    this.values.set(key, value);
    return Promise.resolve();
  }

  delete(key: string): Promise<void> {
    this.values.delete(key);
    return Promise.resolve();
  }
}
