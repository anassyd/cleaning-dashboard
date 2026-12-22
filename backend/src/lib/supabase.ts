import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Env } from '../config/env.js';
import type { Database } from './database.types.js';

export type Db = SupabaseClient<Database>;

/**
 * Creates Supabase clients. There is no service-role client in the API (D-05, D-35):
 *  - `user(token)`: carries the caller's JWT, so RLS applies to every query.
 *  - `anon()`: a fresh, stateless client for the public auth calls (sign-up, sign-in, refresh).
 *    A new one per call, so no session can leak from one request to another.
 *
 * Every call to Supabase (database, Auth, Storage) has a time limit (D-38, Q-38): when Supabase
 * doesn't answer in time the request fails fast and the API answers 503. Automatic retries are off,
 * so the API never repeats a request on its own: a write is sent once. If a write times out, its
 * outcome is unknown, and the client's retry is safe because scans are idempotent on scanId.
 */
export interface ClientFactory {
  user(accessToken: string): Db;
  anon(): Db;
}

const STATELESS_AUTH = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } as const;

/** `fetch` with a time limit. Keeps any signal the caller passed (both can abort). */
export function timedFetch(timeoutMs: number): typeof fetch {
  return (input, init) => {
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
    return fetch(input, { ...init, signal });
  };
}

export function createClientFactory(env: Pick<Env, 'SUPABASE_URL' | 'SUPABASE_ANON_KEY' | 'DB_TIMEOUT_MS'>): ClientFactory {
  const fetchWithTimeout = timedFetch(env.DB_TIMEOUT_MS);
  const common = { db: { retry: false } } as const;
  return {
    user: (accessToken) =>
      createClient<Database>(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
        ...common,
        auth: STATELESS_AUTH,
        global: { fetch: fetchWithTimeout, headers: { Authorization: `Bearer ${accessToken}` } },
      }),
    anon: () =>
      createClient<Database>(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
        ...common,
        auth: STATELESS_AUTH,
        global: { fetch: fetchWithTimeout },
      }),
  };
}

export const PHOTO_BUCKET = 'scan-photos';

/** Admin-uploaded room photos (D-44). Private; read only through signed URLs. */
export const ROOM_PHOTO_BUCKET = 'room-photos';
