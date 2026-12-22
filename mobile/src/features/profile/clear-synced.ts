import type { QueueItem, QueueStore } from '@/features/sync/types';

/** Synced items of this user that can be removed now (their photo is not waiting to upload). */
export function clearableSynced(items: readonly QueueItem[]): number {
  return items.filter((item) => item.status === 'synced' && item.photoStatus !== 'pending' && item.photoStatus !== 'uploading').length;
}

/**
 * "Clear synced history from this device" (App Settings): removes this user's synced queue rows and
 * their photo files, as the engine's 7-day housekeeping does, only sooner. It uses the queue's own
 * `syncedBefore`, so nothing waiting to sync (scans or photos) can be removed. Returns the count.
 */
export async function clearSyncedHistory(queue: QueueStore, userId: string, removePhoto: (path: string) => Promise<void>, now: number): Promise<number> {
  const synced = (await queue.syncedBefore(now + 1)).filter((item) => item.userId === userId);
  for (const item of synced) {
    if (item.photoPath) await removePhoto(item.photoPath);
    await queue.remove(item.scanId);
  }
  return synced.length;
}
