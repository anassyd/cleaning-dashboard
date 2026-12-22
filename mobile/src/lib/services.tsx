import { QueryClient } from '@tanstack/react-query';
import * as SecureStore from 'expo-secure-store';
import { openDatabaseAsync } from 'expo-sqlite';
import { createContext, useContext, type ReactNode } from 'react';
import { SessionManager } from '@/features/auth/session-manager';
import { SecureTokenStorage } from '@/features/auth/token-storage';
import { RoomsCache } from '@/features/rooms/rooms-cache';
import { photoExists, photoFile, removePhoto } from '@/features/scan/photo-storage';
import { SyncEngine } from '@/features/sync/engine';
import { SqliteKeyValueStore, SqliteQueueStore, migrate } from '@/features/sync/sqlite-stores';
import type { KeyValueStore, QueueStore } from '@/features/sync/types';
import { ApiClient } from './api/client';
import { createEndpoints, type Endpoints } from './api/endpoints';
import { isApiError } from './api/api-error';
import { ClockOffset } from './clock';
import { readEnv } from './env';
import { logger } from './logger';
import { useQueueStore, useSessionStore } from './stores';

export interface Services {
  queue: QueueStore;
  kv: KeyValueStore;
  clock: ClockOffset;
  session: SessionManager;
  endpoints: Endpoints;
  engine: SyncEngine;
  roomsCache: RoomsCache;
  queryClient: QueryClient;
  /** Re-reads the queue into the UI store. */
  refreshQueue: () => Promise<void>;
}

/** Builds every long-lived object once, at start-up. */
export async function createServices(): Promise<Services> {
  const env = readEnv();
  const db = await openDatabaseAsync('cpm.db');
  await migrate(db);
  const queue = new SqliteQueueStore(db);
  const kv = new SqliteKeyValueStore(db);
  const clock = new ClockOffset(kv);
  await clock.load();
  const roomsCache = new RoomsCache(kv);

  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        // Retry only failures that can change (offline, 5xx); a 4xx won't.
        retry: (count, error) => count < 2 && (!isApiError(error) || error.retryable),
        staleTime: 30_000,
      },
    },
  });

  const session = new SessionManager({
    storage: new SecureTokenStorage(SecureStore),
    onState: (state) => {
      useSessionStore.getState().set(state);
    },
    // Signing out clears cached server data. The device queue is NOT touched (OFFLINE §9).
    onSignedOut: () => {
      queryClient.clear();
    },
  });

  const client = new ApiClient({
    baseUrl: env.apiUrl,
    session,
    onServerTime: (server, received) => {
      clock.observe(server, received);
    },
  });
  const endpoints = createEndpoints(client);
  session.attach(endpoints);

  const refreshQueue = async (): Promise<void> => {
    const userId = session.userId;
    useQueueStore.getState().setItems(userId ? await queue.list(userId) : []);
  };

  const engine = new SyncEngine({
    queue,
    currentUserId: () => session.userId,
    photos: { remove: removePhoto },
    api: {
      syncScans: (scans) => endpoints.syncScans(scans),
      uploadPhoto: async (scanId, photoPath) => {
        // A missing file would look like a network failure to fetch and be retried forever.
        // A plain Error marks the photo as failed (PHOTO_UNREADABLE) instead.
        if (!photoExists(photoPath)) throw new Error('The photo file is no longer on the device');
        await endpoints.uploadPhoto(scanId, photoFile(photoPath));
      },
    },
    onError: (message, error) => {
      logger.error(message, { error: String(error) });
    },
    onChange: () => {
      refreshQueue().catch((error: unknown) => {
        logger.error('queue refresh failed', { error: String(error) });
      });
    },
  });

  return { queue, kv, clock, session, endpoints, engine, roomsCache, queryClient, refreshQueue };
}

const ServicesContext = createContext<Services | null>(null);

export function ServicesProvider({ services, children }: { services: Services; children: ReactNode }) {
  return <ServicesContext.Provider value={services}>{children}</ServicesContext.Provider>;
}

export function useServices(): Services {
  const services = useContext(ServicesContext);
  if (!services) throw new Error('useServices must be used inside ServicesProvider');
  return services;
}
