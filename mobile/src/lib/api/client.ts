import type { z } from 'zod';
import { ApiError } from './api-error';

/**
 * How the client gets and renews the session. Implemented by the SessionManager, so the client
 * never stores tokens itself.
 */
export type RefreshOutcome = 'renewed' | 'rejected' | 'unavailable';

export interface SessionHooks {
  getAccessToken(): string | null;
  /**
   * Renews the session:
   * - 'renewed': a new access token is ready;
   * - 'rejected': the server refused the refresh token (revoked, expired). The session is over;
   * - 'unavailable': no answer (offline, timeout). The session is NOT over: keep it and try later.
   */
  refresh(): Promise<RefreshOutcome>;
  /** The session can't be renewed: sign out (the offline queue is kept). */
  onSessionLost(): Promise<void>;
}

export interface ApiClientOptions {
  baseUrl: string;
  session: SessionHooks;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  /** Called with each server `Date` header, to estimate the device clock offset (D-17). */
  onServerTime?: (serverTimeMs: number, receivedAtMs: number) => void;
}

interface RequestOptions<T> {
  method?: 'GET' | 'POST' | 'PATCH';
  body?: unknown;
  formData?: FormData;
  /** Response schema. Every response is parsed, so a contract drift fails loudly, never silently. */
  schema?: z.ZodType<T>;
  /** Public routes (login, register, refresh…) don't send a token and never trigger a refresh. */
  auth?: boolean;
  query?: Record<string, string | number | undefined>;
}

/**
 * The single HTTP client of the app (MOBILE §3, rules/error-handling.md):
 * - a time limit per request (an offline phone must not hang);
 * - typed ApiError for every failure, with `status` 0 when nothing came back;
 * - on 401, ONE single-flight refresh shared by all concurrent requests, then one retry. If the
 *   refresh fails, the session is lost (auto-logout); the offline queue is kept by the caller.
 */
export class ApiClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private refreshing: Promise<RefreshOutcome> | null = null;

  constructor(private readonly options: ApiClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
  }

  async request<T>(path: string, options: RequestOptions<T> = {}): Promise<T> {
    const auth = options.auth ?? true;
    const response = await this.send(path, options, auth);

    if (response.status === 401 && auth) {
      const outcome = await this.refreshOnce();
      if (outcome === 'unavailable') {
        // Offline while renewing: not a logout. The caller keeps its work and retries later.
        throw new ApiError(0, 'NETWORK_ERROR', 'Could not renew the session: no connection.');
      }
      if (outcome === 'rejected') {
        await this.options.session.onSessionLost();
        throw ApiError.fromResponse(401, await readJson(response));
      }
      const retried = await this.send(path, options, auth);
      if (retried.status === 401) {
        await this.options.session.onSessionLost();
        throw ApiError.fromResponse(401, await readJson(retried));
      }
      return this.finish(retried, options.schema);
    }
    return this.finish(response, options.schema);
  }

  /** All concurrent 401s wait for the same refresh (no refresh storm, no token race). */
  private refreshOnce(): Promise<RefreshOutcome> {
    if (!this.refreshing) {
      this.refreshing = this.options.session
        .refresh()
        .catch((): RefreshOutcome => 'unavailable')
        .finally(() => {
          this.refreshing = null;
        });
    }
    return this.refreshing;
  }

  private async send<T>(path: string, options: RequestOptions<T>, auth: boolean): Promise<Response> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    const token = auth ? this.options.session.getAccessToken() : null;
    if (token) headers.Authorization = `Bearer ${token}`;
    let body: BodyInit | undefined;
    if (options.formData) {
      body = options.formData;
    } else if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(options.body);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
    }, this.timeoutMs);
    try {
      const response = await this.fetchImpl(this.url(path, options.query), {
        method: options.method ?? 'GET',
        headers,
        ...(body !== undefined ? { body } : {}),
        signal: controller.signal,
      });
      this.observeServerTime(response);
      return response;
    } catch (error: unknown) {
      if (controller.signal.aborted) throw new ApiError(0, 'TIMEOUT', 'The server took too long to answer.');
      throw new ApiError(0, 'NETWORK_ERROR', error instanceof Error ? error.message : 'Network request failed');
    } finally {
      clearTimeout(timer);
    }
  }

  private async finish<T>(response: Response, schema: z.ZodType<T> | undefined): Promise<T> {
    if (response.status === 204) return undefined as T;
    const body = await readJson(response);
    if (!response.ok) throw ApiError.fromResponse(response.status, body);
    if (!schema) return body as T;
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new ApiError(response.status, 'INVALID_RESPONSE', 'The server response was not understood.');
    return parsed.data;
  }

  private observeServerTime(response: Response): void {
    const header = response.headers.get('date');
    if (!header || !this.options.onServerTime) return;
    const serverTime = Date.parse(header);
    if (!Number.isNaN(serverTime)) this.options.onServerTime(serverTime, Date.now());
  }

  private url(path: string, query: RequestOptions<unknown>['query']): string {
    const params = Object.entries(query ?? {})
      .filter((entry): entry is [string, string | number] => entry[1] !== undefined)
      .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
      .join('&');
    return `${this.baseUrl}${path}${params ? `?${params}` : ''}`;
  }
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return (await response.json()) as unknown;
  } catch {
    // Not JSON (a proxy page, an empty body): the status code still tells what happened.
    return null;
  }
}
