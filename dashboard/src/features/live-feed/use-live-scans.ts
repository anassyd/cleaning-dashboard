import type { Scan } from '@cpm/shared';
import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { queryKeys } from '../../lib/api/query-keys';
import { logger } from '../../lib/logger';
import { supabase } from '../../lib/supabase';

export type LiveStatus = 'connecting' | 'live' | 'disconnected';

/** How many scans the feed keeps (DASHBOARD §Dashboard, bonus). */
export const LIVE_FEED_SIZE = 20;
/** Bulk syncs insert up to 100 rows at once: coalesce the events into one refetch. */
const REFETCH_DEBOUNCE_MS = 400;

export interface LiveScans {
  status: LiveStatus;
  feed: UseQueryResult<{ items: Scan[] }>;
}

/**
 * Realtime live feed (bonus, D-48). Subscribes to `postgres_changes` INSERT on `public.scans` with the
 * admin's session, so Realtime applies RLS. The payload is used only as a signal: names and the
 * signed photo URL come from `GET /scans` through the API, never from other tables directly.
 */
export function useLiveScans(): LiveScans {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<LiveStatus>('connecting');
  const feed = useQuery({
    queryKey: queryKeys.liveFeed,
    queryFn: () => api.scans.list({ page: 1, pageSize: LIVE_FEED_SIZE }),
  });

  useEffect(() => {
    let timer: number | undefined;
    const onInsert = (): void => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        // Every scans list (feed, recent, proof trail) and today's KPIs are now stale.
        void queryClient.invalidateQueries({ queryKey: ['scans'] });
        void queryClient.invalidateQueries({ queryKey: ['summary'] });
      }, REFETCH_DEBOUNCE_MS);
    };

    const channel = supabase
      .channel('dashboard-live-scans')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'scans' }, onInsert)
      .subscribe((subscribeState, error) => {
        // Compared as plain strings: the enum type is in realtime-js, which isn't a direct dependency.
        const channelStatus: string = subscribeState;
        if (channelStatus === 'SUBSCRIBED') {
          setStatus('live');
        } else if (channelStatus === 'CHANNEL_ERROR' || channelStatus === 'TIMED_OUT' || channelStatus === 'CLOSED') {
          if (error) logger.warn('Realtime channel problem', { status: channelStatus, message: error.message });
          setStatus('disconnected');
        }
      });

    return () => {
      window.clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [queryClient]);

  return { status, feed };
}
