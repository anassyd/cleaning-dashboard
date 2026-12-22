import type { Session } from '@cpm/shared';
import { ApiError, isApiError } from '@/lib/api/api-error';
import type { RefreshOutcome, SessionHooks } from '@/lib/api/client';
import type { Endpoints } from '@/lib/api/endpoints';
import type { StoredSession, TokenStorage } from './token-storage';

export type SessionStatus = 'restoring' | 'signedOut' | 'signedIn';
/** Why the user is on the login screen, shown as a notice there. */
export type SessionNotice = 'expired' | 'adminAccount' | null;

export interface SessionState {
  status: SessionStatus;
  user: StoredSession['user'] | null;
  notice: SessionNotice;
}

/** An admin signed in on the mobile app, which is for cleaning staff only (Q-26, D-24). */
export class AdminAccountError extends Error {
  override readonly name = 'AdminAccountError';
  constructor() {
    super('This app is for cleaning staff. Please use the web dashboard.');
  }
}

export interface SessionManagerDeps {
  storage: TokenStorage;
  onState: (state: SessionState) => void;
  /** Called when the session ends (logout or lost): clear cached server data. Never the queue. */
  onSignedOut?: () => void;
  now?: () => number;
}

const REFRESH_MARGIN_S = 60;

function toStored(session: Session): StoredSession {
  return {
    accessToken: session.accessToken,
    refreshToken: session.refreshToken,
    expiresAt: session.expiresAt,
    user: session.user,
  };
}

/**
 * The session (D-06): silent refresh, auto-logout only when the refresh is rejected.
 * - Tokens live in memory while the app runs, and in SecureStore at rest.
 * - Offline start: a stored session is trusted until the server says otherwise, so staff can scan
 *   with no network. Scanning needs no token; only syncing does.
 * - Logout clears the tokens and cached server data. The offline queue stays, tagged with the
 *   user id, and syncs after the same user signs in again (OFFLINE §9).
 */
export class SessionManager implements SessionHooks {
  private session: StoredSession | null = null;
  private endpoints: Endpoints | null = null;
  private state: SessionState = { status: 'restoring', user: null, notice: null };
  private readonly now: () => number;

  constructor(private readonly deps: SessionManagerDeps) {
    this.now = deps.now ?? Date.now;
  }

  /** Breaks the client ↔ session cycle: the API client needs the hooks, the session needs the API. */
  attach(endpoints: Endpoints): void {
    this.endpoints = endpoints;
  }

  get current(): SessionState {
    return this.state;
  }

  get userId(): string | null {
    return this.session?.user.id ?? null;
  }

  getAccessToken(): string | null {
    return this.session?.accessToken ?? null;
  }

  /** Called once at start-up. */
  async restore(): Promise<void> {
    const stored = await this.deps.storage.load();
    if (!stored) {
      this.setState({ status: 'signedOut', user: null, notice: null });
      return;
    }
    this.session = stored;
    this.setState({ status: 'signedIn', user: stored.user, notice: null });
    // Check with the server when it can answer. Offline, the stored session stands.
    try {
      await this.ensureFresh();
    } catch (error: unknown) {
      if (!isApiError(error) || error.status !== 0) throw error;
    }
  }

  async login(email: string, password: string): Promise<void> {
    const session = await this.api().login(email, password);
    await this.start(session);
  }

  async register(name: string, email: string, password: string): Promise<{ emailConfirmationRequired: boolean }> {
    const result = await this.api().register(name, email, password);
    if (result.session) await this.start(result.session);
    return { emailConfirmationRequired: result.emailConfirmationRequired };
  }

  /** Renews the access token if it expires within a minute. Safe to call on every foreground event. */
  async ensureFresh(): Promise<void> {
    if (!this.session) return;
    if (this.session.expiresAt - REFRESH_MARGIN_S > this.now() / 1000) return;
    const outcome = await this.refresh();
    if (outcome === 'rejected') await this.onSessionLost();
    if (outcome === 'unavailable') throw new ApiError(0, 'NETWORK_ERROR', 'Could not renew the session: no connection.');
  }

  async refresh(): Promise<RefreshOutcome> {
    const refreshToken = this.session?.refreshToken;
    if (!refreshToken) return 'rejected';
    try {
      const next = toStored(await this.api().refresh(refreshToken));
      this.session = next;
      await this.deps.storage.save(next);
      this.setState({ status: 'signedIn', user: next.user, notice: null });
      return 'renewed';
    } catch (error: unknown) {
      if (isApiError(error) && (error.status === 401 || error.status === 400)) return 'rejected';
      return 'unavailable';
    }
  }

  async onSessionLost(): Promise<void> {
    await this.end('expired');
  }

  /** User-initiated logout. Revokes the session on the server when possible; never blocks on it. */
  async logout(): Promise<void> {
    if (this.session) {
      try {
        await this.api().logout();
      } catch {
        // Offline or already ended: the local sign-out still happens. The token expires on its own.
      }
    }
    await this.end(null);
  }

  private async start(session: Session): Promise<void> {
    if (session.user.role !== 'staff') {
      // Don't keep an admin session on the phone. Revoke it with its own token (best effort).
      this.session = toStored(session);
      try {
        await this.api().logout();
      } catch {
        // Nothing to do: the token was never stored and expires by itself.
      }
      this.session = null;
      this.setState({ status: 'signedOut', user: null, notice: 'adminAccount' });
      throw new AdminAccountError();
    }
    this.session = toStored(session);
    await this.deps.storage.save(this.session);
    this.setState({ status: 'signedIn', user: this.session.user, notice: null });
  }

  private async end(notice: SessionNotice): Promise<void> {
    this.session = null;
    await this.deps.storage.clear();
    this.deps.onSignedOut?.();
    this.setState({ status: 'signedOut', user: null, notice });
  }

  private api(): Endpoints {
    if (!this.endpoints) throw new Error('SessionManager used before attach()');
    return this.endpoints;
  }

  private setState(state: SessionState): void {
    this.state = state;
    this.deps.onState(state);
  }
}
