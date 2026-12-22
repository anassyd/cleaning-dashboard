import { syncProgress, syncWork } from '@/lib/stores';
import { syncView } from './SyncScreen';
import { makeItem } from './test-helpers';

const IDLE = { syncing: false, online: true, runStartWork: null, lastReport: null };
const REPORT = { sent: 0, created: 0, duplicates: 0, rejected: 0, photosUploaded: 0 };

describe('sync progress (from the queue only)', () => {
  it('counts scans to send and photos to upload as work', () => {
    const items = [
      makeItem({ status: 'pending' }),
      makeItem({ status: 'syncing' }),
      makeItem({ status: 'synced', photoStatus: 'pending' }),
      makeItem({ status: 'synced', photoStatus: 'uploaded' }),
      makeItem({ status: 'draft' }),
      makeItem({ status: 'rejected' }),
    ];
    expect(syncWork(items)).toBe(3);
  });

  it('"2 of 3": the work left is compared with the work at the start of the run', () => {
    expect(syncProgress(3, [makeItem({ status: 'pending' }), makeItem({ status: 'synced' })])).toEqual({ done: 2, total: 3 });
    expect(syncProgress(null, [])).toBeNull();
  });

  it('a scan added during the run raises the total instead of going negative', () => {
    expect(syncProgress(1, [makeItem({ status: 'pending' }), makeItem({ status: 'pending' })])).toEqual({ done: 0, total: 2 });
  });
});

describe('syncView', () => {
  it('shows progress while the engine runs', () => {
    const items = [makeItem({ status: 'syncing' }), makeItem({ status: 'synced' }), makeItem({ status: 'synced' })];
    expect(syncView({ ...IDLE, syncing: true, runStartWork: 3, items })).toEqual({ kind: 'syncing', done: 2, total: 3 });
  });

  it('all synced when nothing is waiting', () => {
    expect(syncView({ ...IDLE, items: [makeItem({ status: 'synced' })] })).toEqual({ kind: 'synced' });
  });

  it('offline with items waiting (drafts included)', () => {
    expect(syncView({ ...IDLE, online: false, items: [makeItem({ status: 'pending' }), makeItem({ status: 'draft' })] })).toEqual({ kind: 'offline', waiting: 2 });
  });

  it('an error when the last run stopped early for a reason other than offline', () => {
    const items = [makeItem({ status: 'pending' })];
    expect(syncView({ ...IDLE, items, lastReport: { ...REPORT, stopped: 'error' } })).toEqual({ kind: 'error', waiting: 1, reason: 'error' });
    expect(syncView({ ...IDLE, items, lastReport: { ...REPORT, stopped: 'offline' } })).toEqual({ kind: 'waiting', waiting: 1 });
  });
});
