import { profileSchema } from '@cpm/shared';
import { ApiError } from './api-error';
import { ApiClient, type RefreshOutcome, type SessionHooks } from './client';

interface Call {
  url: string;
  init: RequestInit;
}

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
}

const PROFILE = { id: 'a0000000-0000-4000-8000-000000000011', email: 's@example.test', name: 'Staff', role: 'staff', createdAt: '2026-12-20T09:00:00.000Z' };

function setup(responses: (Response | Error)[], refreshOutcome: RefreshOutcome = 'renewed') {
  const calls: Call[] = [];
  let token = 'old-token';
  const session: SessionHooks & { lost: number; refreshes: number } = {
    lost: 0,
    refreshes: 0,
    getAccessToken: () => token,
    refresh: () => {
      session.refreshes += 1;
      if (refreshOutcome === 'renewed') token = 'new-token';
      return new Promise((resolve) => setTimeout(() => { resolve(refreshOutcome); }, 5));
    },
    onSessionLost: () => {
      session.lost += 1;
      return Promise.resolve();
    },
  };
  const serverTimes: number[] = [];
  const client = new ApiClient({
    baseUrl: 'http://api.test/',
    session,
    timeoutMs: 50,
    onServerTime: (server) => serverTimes.push(server),
    fetchImpl: (input, init) => {
      calls.push({ url: String(input), init: init ?? {} });
      const next = responses.shift();
      if (!next) return Promise.reject(new Error('no scripted response'));
      if (next instanceof Error) return Promise.reject(next);
      return Promise.resolve(next);
    },
  });
  return { client, calls, session, serverTimes };
}

const authHeader = (call: Call | undefined) => (call?.init.headers as Record<string, string> | undefined)?.Authorization;

describe('ApiClient', () => {
  it('sends the bearer token, builds the query and parses the response with the contract schema', async () => {
    const { client, calls } = setup([json(200, PROFILE)]);
    const profile = await client.request('/auth/me', { schema: profileSchema, query: { a: 1, b: undefined } });
    expect(profile.name).toBe('Staff');
    expect(calls[0]?.url).toBe('http://api.test/auth/me?a=1');
    expect(authHeader(calls[0])).toBe('Bearer old-token');
  });

  it('turns an error body into a typed ApiError', async () => {
    const { client } = setup([json(422, { statusCode: 422, error: 'Unprocessable Entity', message: 'Invalid QR code', code: 'QR_TOKEN_INVALID' })]);
    await expect(client.request('/scans', { method: 'POST', body: {} })).rejects.toMatchObject({ status: 422, code: 'QR_TOKEN_INVALID', retryable: false });
  });

  it('keeps validation details', async () => {
    const { client } = setup([json(400, { statusCode: 400, error: 'Bad Request', message: 'x', code: 'VALIDATION_FAILED', details: [{ path: 'email', message: 'bad' }] })]);
    await expect(client.request('/auth/login', { method: 'POST', body: {}, auth: false })).rejects.toMatchObject({ details: [{ path: 'email', message: 'bad' }] });
  });

  it('reports offline as status 0 NETWORK_ERROR and a slow server as TIMEOUT (both retryable)', async () => {
    const offline = setup([new TypeError('Network request failed')]);
    await expect(offline.client.request('/x')).rejects.toMatchObject({ status: 0, code: 'NETWORK_ERROR', retryable: true });

    const hanging = new ApiClient({
      baseUrl: 'http://api.test',
      session: { getAccessToken: () => null, refresh: () => Promise.resolve('rejected'), onSessionLost: () => Promise.resolve() },
      timeoutMs: 20,
      fetchImpl: (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => { reject(new Error('aborted')); });
        }),
    });
    await expect(hanging.request('/x')).rejects.toMatchObject({ status: 0, code: 'TIMEOUT' });
  });

  it('on 401 refreshes once and retries with the new token', async () => {
    const { client, calls, session } = setup([json(401, { code: 'AUTH_TOKEN_INVALID' }), json(200, PROFILE)]);
    await client.request('/auth/me', { schema: profileSchema });
    expect(session.refreshes).toBe(1);
    expect(authHeader(calls[1])).toBe('Bearer new-token');
  });

  it('shares ONE refresh between concurrent 401s', async () => {
    const { client, session } = setup([json(401, {}), json(401, {}), json(401, {}), json(200, PROFILE), json(200, PROFILE), json(200, PROFILE)]);
    await Promise.all([client.request('/a'), client.request('/b'), client.request('/c')]);
    expect(session.refreshes).toBe(1);
  });

  it('signs out when the refresh is rejected (auto-logout)', async () => {
    const { client, session } = setup([json(401, { code: 'AUTH_TOKEN_INVALID', message: 'expired' })], 'rejected');
    await expect(client.request('/auth/me')).rejects.toMatchObject({ status: 401 });
    expect(session.lost).toBe(1);
  });

  it('does NOT sign out when the refresh can\'t reach the server (offline)', async () => {
    const { client, session } = setup([json(401, {})], 'unavailable');
    await expect(client.request('/auth/me')).rejects.toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
    expect(session.lost).toBe(0);
  });

  it('never sends a token or refreshes on public routes', async () => {
    const { client, calls, session } = setup([json(401, { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' })]);
    await expect(client.request('/auth/login', { method: 'POST', body: {}, auth: false })).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect(authHeader(calls[0])).toBeUndefined();
    expect(session.refreshes).toBe(0);
  });

  it('refuses a response that breaks the contract', async () => {
    const { client } = setup([json(200, { id: 'x' })]);
    await expect(client.request('/auth/me', { schema: profileSchema })).rejects.toBeInstanceOf(ApiError);
  });

  it('reads the server clock from the Date header (clock offset, D-17)', async () => {
    const { client, serverTimes } = setup([json(200, PROFILE, { date: 'Sun, 20 Dec 2026 09:00:00 GMT' })]);
    await client.request('/auth/me');
    expect(serverTimes).toEqual([Date.UTC(2026, 11, 20, 9, 0, 0)]);
  });
});
