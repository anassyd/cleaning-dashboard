import type { z } from 'zod';
import { translate } from '../i18n';
import { ApiError, apiErrorFrom } from './errors';

export type QueryValue = string | number | boolean | null | undefined;
export type Query = Record<string, QueryValue>;

export interface ApiClientOptions {
  baseUrl: string;
  /** The current access token, or null when signed out. */
  getAccessToken: () => Promise<string | null>;
  /** Refreshes the session once; resolves to the new access token or null if it can't be renewed. */
  refreshSession: () => Promise<string | null>;
  /** Called when the session can't be renewed (sign out + redirect to /login). */
  onUnauthorized: () => void;
  fetchImpl?: typeof fetch;
}

export interface DownloadedFile {
  blob: Blob;
  fileName: string | null;
}

export interface ApiClient {
  get<T extends z.ZodType>(path: string, schema: T, query?: Query): Promise<z.infer<T>>;
  post<T extends z.ZodType>(path: string, schema: T, body?: unknown): Promise<z.infer<T>>;
  patch<T extends z.ZodType>(path: string, schema: T, body: unknown): Promise<z.infer<T>>;
  put<T extends z.ZodType>(path: string, schema: T, body: unknown): Promise<z.infer<T>>;
  upload<T extends z.ZodType>(path: string, schema: T, form: FormData): Promise<z.infer<T>>;
  delete<T extends z.ZodType>(path: string, schema: T): Promise<z.infer<T>>;
  download(path: string, query?: Query): Promise<DownloadedFile>;
}

export function buildUrl(baseUrl: string, path: string, query?: Query): string {
  const url = new URL(path, `${baseUrl}/`);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value));
  }
  return url.toString();
}

/** `attachment; filename="proof_room-101.csv"` → `proof_room-101.csv`. */
export function fileNameFrom(contentDisposition: string | null): string | null {
  if (!contentDisposition) return null;
  const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(contentDisposition);
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

/**
 * The only HTTP path to the API. Sends the Supabase access token as a Bearer token, parses every
 * JSON response with the shared Zod schema, and on a 401 refreshes the session once (single-flight)
 * and retries. If the refresh fails or the retry is still 401, the session is ended.
 */
export function createApiClient(options: ApiClientOptions): ApiClient {
  const doFetch = options.fetchImpl ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));
  let refreshing: Promise<string | null> | null = null;

  function refreshOnce(): Promise<string | null> {
    refreshing ??= options.refreshSession().finally(() => {
      refreshing = null;
    });
    return refreshing;
  }

  async function send(url: string, init: RequestInit, token: string | null): Promise<Response> {
    const headers = new Headers(init.headers);
    if (token) headers.set('Authorization', `Bearer ${token}`);
    return doFetch(url, { ...init, headers });
  }

  async function request(path: string, init: RequestInit, query?: Query): Promise<Response> {
    const url = buildUrl(options.baseUrl, path, query);
    const token = await options.getAccessToken();
    let response = await send(url, init, token);
    if (response.status === 401) {
      const renewed = await refreshOnce().catch(() => null);
      if (renewed) response = await send(url, init, renewed);
      if (!renewed || response.status === 401) {
        options.onUnauthorized();
        throw await apiErrorFrom(response);
      }
    }
    if (!response.ok) throw await apiErrorFrom(response);
    return response;
  }

  async function json<T extends z.ZodType>(response: Response, schema: T): Promise<z.infer<T>> {
    const parsed = schema.safeParse(await response.json());
    if (!parsed.success) {
      throw new ApiError({
        statusCode: response.status,
        message: translate('common.unexpectedResponse'),
        requestId: response.headers.get('x-request-id'),
      });
    }
    return parsed.data;
  }

  const jsonInit = (method: string, body: unknown): RequestInit => ({
    method,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body ?? {}),
  });

  return {
    async get(path, schema, query) {
      return json(await request(path, { method: 'GET', headers: { Accept: 'application/json' } }, query), schema);
    },
    async post(path, schema, body) {
      return json(await request(path, jsonInit('POST', body)), schema);
    },
    async patch(path, schema, body) {
      return json(await request(path, jsonInit('PATCH', body)), schema);
    },
    async put(path, schema, body) {
      return json(await request(path, jsonInit('PUT', body)), schema);
    },
    async upload(path, schema, form) {
      return json(await request(path, { method: 'POST', body: form }), schema);
    },
    async delete(path, schema) {
      return json(await request(path, { method: 'DELETE', headers: { Accept: 'application/json' } }), schema);
    },
    async download(path, query) {
      const response = await request(path, { method: 'GET' }, query);
      return { blob: await response.blob(), fileName: fileNameFrom(response.headers.get('content-disposition')) };
    },
  };
}
