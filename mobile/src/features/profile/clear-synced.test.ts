import { MemoryQueueStore } from '@/features/sync/memory-stores';
import { makeItem } from '@/features/sync/test-helpers';
import { clearableSynced, clearSyncedHistory } from './clear-synced';

describe('clear synced history (App Settings)', () => {
  it('removes only this user\'s synced items whose photo is not waiting, with their files', async () => {
    const queue = new MemoryQueueStore();
    const mine = makeItem({ userId: 'u1', status: 'synced', photoStatus: 'uploaded', photoPath: 'file:///p1.jpg', createdAt: 1 });
    const photoWaiting = makeItem({ userId: 'u1', status: 'synced', photoStatus: 'pending', photoPath: 'file:///p2.jpg', createdAt: 1 });
    const pending = makeItem({ userId: 'u1', status: 'pending', createdAt: 1 });
    const rejected = makeItem({ userId: 'u1', status: 'rejected', createdAt: 1 });
    const other = makeItem({ userId: 'u2', status: 'synced', createdAt: 1 });
    for (const item of [mine, photoWaiting, pending, rejected, other]) await queue.add(item);
    const removed: string[] = [];

    const count = await clearSyncedHistory(queue, 'u1', (path) => { removed.push(path); return Promise.resolve(); }, 1000);

    expect(count).toBe(1);
    expect(removed).toEqual(['file:///p1.jpg']);
    expect((await queue.list('u1')).map((item) => item.scanId).sort()).toEqual([photoWaiting.scanId, pending.scanId, rejected.scanId].sort());
    expect(await queue.list('u2')).toHaveLength(1);
  });

  it('counts what can be cleared', () => {
    expect(clearableSynced([makeItem({ status: 'synced' }), makeItem({ status: 'synced', photoStatus: 'uploading' }), makeItem({ status: 'pending' })])).toBe(1);
  });
});
