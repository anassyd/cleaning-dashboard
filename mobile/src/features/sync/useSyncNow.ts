import { useCallback } from 'react';
import { logger } from '@/lib/logger';
import { useServices } from '@/lib/services';
import { useQueueStore } from '@/lib/stores';

/**
 * "Sync now" for the UI: the engine's own `syncNow()` (ignores backoff), with the same bookkeeping
 * as the automatic triggers (syncing flag, last report, cache refresh). No sync logic here.
 */
export function useSyncNow(): () => void {
  const { engine, queryClient } = useServices();
  return useCallback(() => {
    useQueueStore.getState().setSyncing(true);
    engine
      .syncNow()
      .then((report) => {
        useQueueStore.getState().setReport(report, Date.now());
        if (report.created + report.duplicates + report.photosUploaded > 0) {
          void queryClient.invalidateQueries({ queryKey: ['rooms'] });
          void queryClient.invalidateQueries({ queryKey: ['scans'] });
        }
      })
      .catch((error: unknown) => {
        logger.error('sync now failed', { error: String(error) });
      })
      .finally(() => {
        useQueueStore.getState().setSyncing(false);
      });
  }, [engine, queryClient]);
}
