import { roomAdminSchema } from '@cpm/shared';
import { describe, expect, it, vi } from 'vitest';
import { ApiError, fieldErrorsOf } from './errors';
import { buildUrl, createApiClient, fileNameFrom } from './client';
import { z } from 'zod';

const okSchema = z.object({ ok: z.boolean() });

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
}

function setup(responses: Response[], refreshed: string | null = 'new-token') {
  const fetchImpl = vi.fn<typeof fetch>();
  for (const response of responses) fetchImpl.mockResolvedValueOnce(response);
  const refreshSession = vi.fn(() => Promise.resolve(refreshed));
  const onUnauthorized = vi.fn();
  const client = createApiClient({
    baseUrl: 'http://api.test',
    getAccessToken: () => Promise.resolve('old-token'),
    refreshSession,
    onUnauthorized,
    fetchImpl,
  });
  const authOf = (call: number) => new Headers(fetchImpl.mock.calls[call]?.[1]?.headers).get('Authorization');
  return { client, fetchImpl, refreshSession, onUnauthorized, authOf };
}

const unauthorized = () => json(401, { statusCode: 401, error: 'Unauthorized', message: 'The session is invalid or has expired.', code: 'AUTH_TOKEN_INVALID' });

describe('api client', () => {
  it('sends the bearer token and parses the body with the schema', async () => {
    const { client, authOf } = setup([json(200, { ok: true })]);
    await expect(client.get('/x', okSchema)).resolves.toEqual({ ok: true });
    expect(authOf(0)).toBe('Bearer old-token');
  });

  it('on 401 refreshes once and retries with the new token', async () => {
    const { client, refreshSession, onUnauthorized, authOf } = setup([unauthorized(), json(200, { ok: true })]);
    await expect(client.get('/x', okSchema)).resolves.toEqual({ ok: true });
    expect(refreshSession).toHaveBeenCalledTimes(1);
    expect(authOf(1)).toBe('Bearer new-token');
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('ends the session when the refresh fails', async () => {
    const { client, fetchImpl, onUnauthorized } = setup([unauthorized()], null);
    await expect(client.get('/x', okSchema)).rejects.toMatchObject({ statusCode: 401, code: 'AUTH_TOKEN_INVALID' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('ends the session when the retry is still 401 (no refresh loop)', async () => {
    const { client, refreshSession, onUnauthorized, fetchImpl } = setup([unauthorized(), unauthorized()]);
    await expect(client.get('/x', okSchema)).rejects.toBeInstanceOf(ApiError);
    expect(refreshSession).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('shares one refresh between concurrent 401s (single-flight)', async () => {
    const { client, refreshSession } = setup([unauthorized(), unauthorized(), json(200, { ok: true }), json(200, { ok: true })]);
    await Promise.all([client.get('/a', okSchema), client.get('/b', okSchema)]);
    expect(refreshSession).toHaveBeenCalledTimes(1);
  });

  it('turns an error body into a typed ApiError with the request id', async () => {
    const { client } = setup([
      json(409, { statusCode: 409, error: 'Conflict', message: 'A room with this name already exists on this floor.', code: 'ROOM_NAME_TAKEN' }, { 'x-request-id': 'req-1' }),
    ]);
    await expect(client.post('/rooms', roomAdminSchema, {})).rejects.toMatchObject({ statusCode: 409, code: 'ROOM_NAME_TAKEN', requestId: 'req-1' });
  });

  it('rejects a response that does not match the contract', async () => {
    const { client } = setup([json(200, { unexpected: true })]);
    await expect(client.get('/x', okSchema)).rejects.toMatchObject({ message: 'The server sent an unexpected response.' });
  });

  it('downloads a file with the name from Content-Disposition', async () => {
    const { client } = setup([new Response('a,b', { status: 200, headers: { 'Content-Disposition': 'attachment; filename="proof_room-101.csv"' } })]);
    const file = await client.download('/reports/proof', { roomId: 'r', format: 'csv' });
    expect(file.fileName).toBe('proof_room-101.csv');
    expect(await file.blob.text()).toBe('a,b');
  });
});

describe('helpers', () => {
  it('builds URLs without empty query values', () => {
    expect(buildUrl('http://api.test', '/scans', { page: 1, roomId: undefined, from: '' })).toBe('http://api.test/scans?page=1');
  });

  it('reads a file name from Content-Disposition', () => {
    expect(fileNameFrom('attachment; filename="a b.pdf"')).toBe('a b.pdf');
    expect(fileNameFrom(null)).toBeNull();
  });

  it('maps validation details to field names', () => {
    const error = new ApiError({ statusCode: 400, message: 'bad', code: 'VALIDATION_FAILED', details: [{ path: 'body.name', message: 'Too long' }] });
    expect(fieldErrorsOf(error)).toEqual({ name: 'Too long' });
  });
});
