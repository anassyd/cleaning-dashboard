import NetInfo from '@react-native-community/netinfo';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { logger } from '@/lib/logger';
import type { Services } from '@/lib/services';
import { useNetworkStore, useQueueStore } from '@/lib/stores';

const INTERVAL_MS = 60_000;

/**
 * When the queue is sent (OFFLINE §5): back online, app back in the foreground, after sign-in,
 * and every 60 s while something is waiting. The engine is single-flight, so overlapping triggers
 * are harmless.
 */
export function useSyncTriggers(services: Services, signedIn: boolean): void {
  useEffect(() => {
    if (!signedIn) return;
    const { engine, session, refreshQueue, queryClient } = services;

    const run = (reason: string): void => {
      useQueueStore.getState().setSyncing(true);
      engine
        .run()
        .then((report) => {
          useQueueStore.getState().setReport(report, Date.now());
          // New scans or photos on the server: the rooms' status and the history are out of date.
          if (report.created + report.duplicates + report.photosUploaded > 0) {
            void queryClient.invalidateQueries({ queryKey: ['rooms'] });
            void queryClient.invalidateQueries({ queryKey: ['scans'] });
          }
          logger.debug('sync finished', { reason, ...report });
        })
        .catch((error: unknown) => {
          logger.error('sync failed', { reason, error: String(error) });
        })
        .finally(() => {
          useQueueStore.getState().setSyncing(false);
        });
    };

    void refreshQueue();
    run('signed-in');

    const unsubscribeNet = NetInfo.addEventListener((state) => {
      const online = state.isConnected === true && state.isInternetReachable !== false;
      const wasOnline = useNetworkStore.getState().online;
      useNetworkStore.getState().setOnline(online);
      if (online && !wasOnline) run('back-online');
    });

    const appState = AppState.addEventListener('change', (next) => {
      if (next !== 'active') return;
      session
        .ensureFresh()
        .catch(() => {
          // Offline: the stored session stands. The run below will back off.
        })
        .finally(() => {
          run('foreground');
        });
    });

    const timer = setInterval(() => {
      const waiting = useQueueStore.getState().items.some((item) => item.status === 'pending' || item.photoStatus === 'pending');
      if (waiting && AppState.currentState === 'active') run('interval');
    }, INTERVAL_MS);

    return () => {
      unsubscribeNet();
      appState.remove();
      clearInterval(timer);
    };
  }, [services, signedIn]);
}
