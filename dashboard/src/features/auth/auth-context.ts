import type { Profile } from '@cpm/shared';
import type { Session } from '@supabase/supabase-js';
import { createContext, useContext } from 'react';

export const ADMIN_ONLY_MESSAGE = 'This dashboard is for administrators only.';

export type AuthState =
  | { status: 'loading' }
  | { status: 'signedOut'; reason?: 'not_admin' }
  /** /reset-password: a recovery session of any role, never checked for admin (D-07). */
  | { status: 'recovery'; session: Session | null }
  | { status: 'error'; error: unknown }
  | { status: 'admin'; profile: Profile };

export type SignInResult = { ok: true } | { ok: false; message: string };

export interface AuthContextValue {
  state: AuthState;
  signIn: (email: string, password: string) => Promise<SignInResult>;
  signOut: () => Promise<void>;
  retry: () => void;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>');
  return value;
}
