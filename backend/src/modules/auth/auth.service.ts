import type { LoginBody, Profile, RegisterBody, Role, Session } from '@cpm/shared';
import type { AuthError, Session as SupabaseSession, User } from '@supabase/supabase-js';
import type { FastifyBaseLogger } from 'fastify';
import { AppError } from '../../lib/app-error.js';
import { unwrap } from '../../lib/db-errors.js';
import type { ClientFactory, Db } from '../../lib/supabase.js';
import { toUtcIso } from '../../lib/time.js';
import { isUpstreamUnavailable } from '../../lib/unavailable.js';

/**
 * Auth goes through Supabase Auth (D-05): no custom token storage, no own JWT signing.
 * Messages are generic, so the API never reveals whether an email has an account.
 */

interface ProfileRow {
  id: string;
  name: string;
  role: Role;
  created_at: string;
}

async function readProfile(client: Db, userId: string): Promise<ProfileRow> {
  const row = unwrap(await client.from('profiles').select('id, name, role, created_at').eq('id', userId).maybeSingle());
  // A signed-in user without a profile has no role in this system.
  if (!row) throw AppError.of('FORBIDDEN');
  return row;
}

function toSession(session: SupabaseSession, profile: ProfileRow): Session {
  return {
    accessToken: session.access_token,
    refreshToken: session.refresh_token,
    expiresAt: session.expires_at ?? Math.floor(Date.now() / 1000) + session.expires_in,
    tokenType: 'bearer',
    user: { id: profile.id, email: session.user.email ?? '', name: profile.name, role: profile.role },
  };
}

function toProfile(row: ProfileRow, email: string): Profile {
  return { id: row.id, email, name: row.name, role: row.role, createdAt: toUtcIso(row.created_at) };
}

/** GoTrue refused the request itself (bad credentials or token): a 4xx with a status. */
function isClientRejection(error: AuthError): boolean {
  return typeof error.status === 'number' && error.status >= 400 && error.status < 500;
}

/** Auth didn't answer, or answered with a 5xx (D-38): the service is unavailable, not the user's fault. */
function isUnavailable(error: AuthError): boolean {
  return isUpstreamUnavailable(error) || (typeof error.status === 'number' && (error.status === 0 || error.status >= 500));
}

function isRateLimited(error: AuthError): boolean {
  return error.status === 429 || error.code === 'over_request_rate_limit' || error.code === 'over_email_send_rate_limit';
}

export class AuthService {
  constructor(
    private readonly clients: ClientFactory,
    private readonly log: FastifyBaseLogger,
    private readonly passwordResetRedirect: string | undefined,
  ) {}

  async register(input: RegisterBody): Promise<{ user: Profile; session: Session | null; emailConfirmationRequired: boolean }> {
    const { data, error } = await this.clients.anon().auth.signUp({
      email: input.email,
      password: input.password,
      options: { data: { name: input.name } },
    });

    if (error) {
      if (isUnavailable(error)) throw AppError.of('SERVICE_UNAVAILABLE');
      if (isRateLimited(error)) throw AppError.of('RATE_LIMITED');
      if (error.code === 'user_already_exists' || error.code === 'email_exists') throw AppError.of('EMAIL_UNAVAILABLE');
      if (error.code === 'weak_password') {
        throw AppError.of('VALIDATION_FAILED', undefined, [{ path: 'password', message: 'Password is too weak' }]);
      }
      throw new Error(`Sign-up failed: ${error.code ?? error.status ?? 'unknown'}`);
    }

    const user: User | null = data.user;
    if (!user) throw new Error('Sign-up returned no user');

    // With email confirmation disabled (D-09) Supabase returns a session at once.
    if (data.session) {
      const profile = await readProfile(this.clients.user(data.session.access_token), user.id);
      return {
        user: toProfile(profile, user.email ?? input.email),
        session: toSession(data.session, profile),
        emailConfirmationRequired: false,
      };
    }

    // Confirmation required (not the challenge setup, but handled): the trigger made a staff profile.
    return {
      user: { id: user.id, email: user.email ?? input.email, name: input.name, role: 'staff', createdAt: toUtcIso(user.created_at) },
      session: null,
      emailConfirmationRequired: true,
    };
  }

  async login(input: LoginBody): Promise<Session> {
    const { data, error } = await this.clients.anon().auth.signInWithPassword({ email: input.email, password: input.password });
    if (error) {
      if (isUnavailable(error)) throw AppError.of('SERVICE_UNAVAILABLE');
      if (isRateLimited(error)) throw AppError.of('RATE_LIMITED');
      // Wrong password, unknown email and unconfirmed email all look the same (no enumeration).
      if (isClientRejection(error)) throw AppError.of('INVALID_CREDENTIALS');
      // Anything else (Auth unreachable, 5xx) is our failure, not the user's password.
      throw new Error(`Sign-in failed: ${error.code ?? error.status ?? 'unknown'}`);
    }
    const profile = await readProfile(this.clients.user(data.session.access_token), data.user.id);
    return toSession(data.session, profile);
  }

  async forgotPassword(email: string): Promise<void> {
    const { error } = await this.clients
      .anon()
      .auth.resetPasswordForEmail(email, this.passwordResetRedirect ? { redirectTo: this.passwordResetRedirect } : {});
    if (error) {
      // An outage is not an enumeration risk: say so (503) instead of claiming an email was sent.
      if (isUnavailable(error)) throw AppError.of('SERVICE_UNAVAILABLE');
      // Otherwise the response is always the same (no enumeration), but the failure is recorded.
      this.log.warn({ code: error.code, status: error.status }, 'password reset request failed');
    }
  }

  async me(client: Db, userId: string, email: string): Promise<Profile> {
    return toProfile(await readProfile(client, userId), email);
  }

  async refresh(refreshToken: string): Promise<Session> {
    const { data, error } = await this.clients.anon().auth.refreshSession({ refresh_token: refreshToken });
    if (error) {
      if (isUnavailable(error)) throw AppError.of('SERVICE_UNAVAILABLE');
      if (isRateLimited(error)) throw AppError.of('RATE_LIMITED');
      if (isClientRejection(error)) throw AppError.of('AUTH_TOKEN_INVALID');
      throw new Error(`Refresh failed: ${error.code ?? error.status ?? 'unknown'}`);
    }
    if (!data.session || !data.user) throw AppError.of('AUTH_TOKEN_INVALID');
    const profile = await readProfile(this.clients.user(data.session.access_token), data.user.id);
    return toSession(data.session, profile);
  }

  /**
   * Revokes this session in Supabase Auth. Uses the caller's own JWT (GoTrue `/logout`), not the
   * service role. An already-ended session counts as logged out.
   */
  async logout(accessToken: string): Promise<void> {
    const { error } = await this.clients.anon().auth.admin.signOut(accessToken, 'local');
    if (error && isUnavailable(error)) throw AppError.of('SERVICE_UNAVAILABLE');
    if (error && error.status !== 401 && error.status !== 403 && error.status !== 404) {
      throw new Error(`Sign-out failed: ${error.code ?? error.status ?? 'unknown'}`);
    }
  }
}
