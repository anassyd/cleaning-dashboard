import { create } from 'zustand';
import type { SessionState } from '@/features/auth/session-manager';
import type { SyncReport } from '@/features/sync/engine';
import type { QueueItem } from '@/features/sync/types';

/** Session status for the UI (no tokens here: they stay in the SessionManager and SecureStore). */
export const useSessionStore = create<SessionState & { set: (state: SessionState) => void }>((set) => ({
  status: 'restoring',
  user: null,
  notice: null,
  set: (state) => {
    set(state);
  },
}));

interface QueueState {
  items: QueueItem[];
  lastSyncAt: number | null;
  lastReport: SyncReport | null;
  syncing: boolean;
  /** Work waiting when the current run started (for "2 of 3 items"); null when idle. */
  runStartWork: number | null;
  setItems: (items: QueueItem[]) => void;
  setSyncing: (syncing: boolean) => void;
  setReport: (report: SyncReport, at: number) => void;
}

/** A read model of the device queue, refreshed after every engine change. */
export const useQueueStore = create<QueueState>((set) => ({
  items: [],
  lastSyncAt: null,
  lastReport: null,
  syncing: false,
  runStartWork: null,
  setItems: (items) => {
    set({ items });
  },
  setSyncing: (syncing) => {
    set((state) => ({ syncing, runStartWork: syncing ? (state.runStartWork ?? syncWork(state.items)) : null }));
  },
  setReport: (lastReport, at) => {
    set((state) => ({ lastReport, lastSyncAt: lastReport.stopped === null ? at : state.lastSyncAt }));
  },
}));

export const useNetworkStore = create<{ online: boolean; setOnline: (online: boolean) => void }>((set) => ({
  online: true,
  setOnline: (online) => {
    set({ online });
  },
}));

/** Items the user should see as "not on the server yet". */
export function unsentCount(items: readonly QueueItem[]): number {
  return items.filter((item) => item.status === 'pending' || item.status === 'syncing' || item.status === 'draft').length;
}

/** What a sync run has to do: scans to send and photos to upload. */
export function syncWork(items: readonly QueueItem[]): number {
  return items.filter(
    (item) => item.status === 'pending' || item.status === 'syncing' || (item.status === 'synced' && (item.photoStatus === 'pending' || item.photoStatus === 'uploading')),
  ).length;
}

/**
 * Progress of the current run, from the queue only (nothing invented): how much of the work that
 * was waiting at the start is done. New scans added during the run raise the total.
 */
export function syncProgress(runStartWork: number | null, items: readonly QueueItem[]): { done: number; total: number } | null {
  if (runStartWork === null) return null;
  const left = syncWork(items);
  const total = Math.max(runStartWork, left);
  return { done: total - left, total };
}
