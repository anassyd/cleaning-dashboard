import { createClient, type AuthError } from '@supabase/supabase-js';
import type { Env } from '../config/env.js';
import { AppError } from './app-error.js';
import { timedFetch } from './supabase.js';
import { isUpstreamUnavailable } from './unavailable.js';

/** Far-future ban used for "deactivated" (GoTrue takes a Go duration; about 100 years). */
const DEACTIVATED_BAN = '876000h';

/**
 * The ONLY use of the service-role key in the API (D-50, replacing D-35's "no service role").
 *
 * Why the caller's JWT can't do this: creating an Auth user for someone else and banning/unbanning
 * an Auth user are GoTrue admin operations, which require the service role. This client is used
 * for exactly those calls (createUser, updateUserById, deleteUser for a failed create) and never for
 * data queries: profiles and audit entries are written through the caller's JWT (RLS + SECURITY
 * DEFINER functions that check `is_admin()`).
 *
 * The key is optional. Without it, `isConfigured` is false and the staff-management routes answer
 * 503 STAFF_ADMIN_UNAVAILABLE; the rest of the API is unaffected.
 */
export interface AuthAdmin {
  readonly isConfigured: boolean;
  /** Creates a confirmed Auth user; `handle_new_user` gives it the staff profile. Returns its id. */
  createUser(input: { email: string; password: string; name: string }): Promise<string>;
  /** Bans (deactivate) or un-bans (reactivate) an Auth user. */
  setBanned(userId: string, isBanned: boolean): Promise<void>;
  /** Compensation only: removes a user created a moment ago when its audit entry could not be written. */
  deleteUser(userId: string): Promise<void>;
}

function fail(error: AuthError, action: string): never {
  if (isUpstreamUnavailable(error) || (typeof error.status === 'number' && (error.status === 0 || error.status >= 500))) {
    throw AppError.of('SERVICE_UNAVAILABLE');
  }
  throw new Error(`Auth admin ${action} failed: ${error.code ?? String(error.status ?? 'unknown')}`);
}

export function createAuthAdmin(env: Pick<Env, 'SUPABASE_URL' | 'SUPABASE_SERVICE_ROLE_KEY' | 'DB_TIMEOUT_MS'>): AuthAdmin {
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) {
    const unavailable = (): Promise<never> => Promise.reject(AppError.of('STAFF_ADMIN_UNAVAILABLE'));
    return { isConfigured: false, createUser: unavailable, setBanned: unavailable, deleteUser: unavailable };
  }

  // Service role: Auth admin API only (see the interface comment). No session is ever stored.
  const admin = createClient(env.SUPABASE_URL, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: timedFetch(env.DB_TIMEOUT_MS) },
  }).auth.admin;

  return {
    isConfigured: true,
    async createUser({ email, password, name }) {
      const { data, error } = await admin.createUser({ email, password, email_confirm: true, user_metadata: { name } });
      if (error) {
        if (error.code === 'email_exists' || error.code === 'user_already_exists') throw AppError.of('USER_EMAIL_TAKEN');
        if (error.code === 'weak_password') {
          throw AppError.of('VALIDATION_FAILED', undefined, [{ path: 'password', message: 'Password is too weak' }]);
        }
        fail(error, 'createUser');
      }
      return data.user.id;
    },
    async setBanned(userId, isBanned) {
      const { error } = await admin.updateUserById(userId, { ban_duration: isBanned ? DEACTIVATED_BAN : 'none' });
      if (error) fail(error, 'updateUserById');
    },
    async deleteUser(userId) {
      const { error } = await admin.deleteUser(userId);
      if (error) fail(error, 'deleteUser');
    },
  };
}
