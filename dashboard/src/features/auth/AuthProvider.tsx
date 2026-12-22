import type { Profile } from '@cpm/shared';
import type { Session } from '@supabase/supabase-js';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { toast } from 'sonner';
import { api } from '../../lib/api';
import { appRoleOf } from '../../lib/jwt';
import { supabase } from '../../lib/supabase';
import { AuthContext, type AuthContextValue, type AuthState, type SignInResult } from './auth-context';
import { translate } from '../../lib/i18n';

export const RESET_PASSWORD_PATH = '/reset-password';

type Verification =
  | { userId: string; attempt: number; kind: 'admin'; profile: Profile }
  | { userId: string; attempt: number; kind: 'not_admin' }
  | { userId: string; attempt: number; kind: 'error'; error: unknown };

function isAdminToken(session: Session): boolean {
  return appRoleOf(session.access_token) === 'admin';
}

/**
 * Holds the supabase-js session and decides whether it belongs to an admin (DASHBOARD §2):
 * the `app_role` claim must be `admin`, confirmed by `GET /auth/me`. Any other signed-in user is
 * signed out with a toast. The API and RLS enforce the role again on every request.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const { pathname } = useLocation();
  const isRecoveryRoute = pathname === RESET_PASSWORD_PATH;
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [verification, setVerification] = useState<Verification | null>(null);
  const [wasRejected, setWasRejected] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let isActive = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (isActive) setSession(data.session);
    });
    // The callback only stores the session: calling other supabase methods inside it can deadlock.
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
    });
    return () => {
      isActive = false;
      data.subscription.unsubscribe();
    };
  }, []);

  // The session object changes on every token refresh; verification re-runs only when the user changes.
  const userId = session?.user.id ?? null;
  const hasAdminClaim = session ? isAdminToken(session) : false;

  useEffect(() => {
    if (isRecoveryRoute || !userId) return;
    let isActive = true;
    const reject = () => {
      toast.error(translate('auth.adminOnly'), { id: 'admin-only' });
      void supabase.auth.signOut().finally(() => {
        setWasRejected(true);
      });
    };
    if (!hasAdminClaim) {
      reject();
      return;
    }
    api.auth
      .me()
      .then((profile) => {
        if (!isActive) return;
        if (profile.role !== 'admin') {
          setVerification({ userId, attempt, kind: 'not_admin' });
          reject();
          return;
        }
        setWasRejected(false);
        setVerification({ userId, attempt, kind: 'admin', profile });
      })
      .catch((error: unknown) => {
        if (isActive) setVerification({ userId, attempt, kind: 'error', error });
      });
    return () => {
      isActive = false;
    };
  }, [userId, hasAdminClaim, isRecoveryRoute, attempt]);

  const state = useMemo<AuthState>(() => {
    if (session === undefined) return { status: 'loading' };
    if (isRecoveryRoute) return { status: 'recovery', session };
    if (!session) return wasRejected ? { status: 'signedOut', reason: 'not_admin' } : { status: 'signedOut' };
    if (!hasAdminClaim) return { status: 'signedOut', reason: 'not_admin' };
    if (verification?.userId !== session.user.id || verification.attempt !== attempt) return { status: 'loading' };
    switch (verification.kind) {
      case 'admin':
        return { status: 'admin', profile: verification.profile };
      case 'not_admin':
        return { status: 'signedOut', reason: 'not_admin' };
      case 'error':
        return { status: 'error', error: verification.error };
    }
  }, [session, isRecoveryRoute, wasRejected, hasAdminClaim, verification, attempt]);

  const signIn = useCallback(async (email: string, password: string): Promise<SignInResult> => {
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (!error) return { ok: true };
      if (error.status === 429) return { ok: false, message: translate('auth.tooMany') };
      if (error.status !== undefined && error.status >= 500) return { ok: false, message: translate('auth.unavailable') };
      // Generic on purpose: never reveal whether the email exists.
      return { ok: false, message: translate('auth.invalid') };
    } catch {
      return { ok: false, message: translate('common.networkError') };
    }
  }, []);

  const signOut = useCallback(async () => {
    const { error } = await supabase.auth.signOut();
    queryClient.clear();
    if (error) {
      toast.error(translate('auth.signedOutOffline'));
      return;
    }
    toast.success(translate('auth.signedOut'));
  }, [queryClient]);

  const retry = useCallback(() => {
    setAttempt((value) => value + 1);
  }, []);

  const value = useMemo<AuthContextValue>(() => ({ state, signIn, signOut, retry }), [state, signIn, signOut, retry]);
  return <AuthContext value={value}>{children}</AuthContext>;
}
