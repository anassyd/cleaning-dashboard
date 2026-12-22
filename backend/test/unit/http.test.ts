import type { FastifyInstance } from 'fastify';
import { SignJWT } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { UNIT_JWT_SECRET, UNIT_SUPABASE_URL, bearer, unitApp } from '../helpers/app.js';

/**
 * HTTP behaviour that needs no database: the error format, validation, authentication,
 * role guards, request ids, CORS and rate limits. Tokens use the legacy HS256 path.
 */
const ISSUER = `${UNIT_SUPABASE_URL}/auth/v1`;
const SECRET = new TextEncoder().encode(UNIT_JWT_SECRET);
const USER_ID = 'a0000000-0000-4000-8000-000000000099';

async function token(claims: Record<string, unknown>, options: { issuer?: string; audience?: string; expiresIn?: string } = {}): Promise<string> {
  return new SignJWT(claims)
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(USER_ID)
    .setIssuer(options.issuer ?? ISSUER)
    .setAudience(options.audience ?? 'authenticated')
    .setIssuedAt()
    .setExpirationTime(options.expiresIn ?? '5m')
    .sign(SECRET);
}

let app: FastifyInstance;
beforeAll(async () => {
  app = await unitApp();
});
afterAll(async () => {
  await app.close();
});

describe('error format', () => {
  it('renders unknown routes as { statusCode, error, message, code }', async () => {
    const response = await app.inject({ method: 'GET', url: '/nope' });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ statusCode: 404, error: 'Not Found', message: 'The resource was not found.', code: 'NOT_FOUND' });
  });

  it('lists every invalid and unknown field in details', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/auth/register',
      payload: { name: '', email: 'not-an-email', password: 'short', role: 'admin' },
    });
    expect(response.statusCode).toBe(400);
    const body = response.json<{ code: string; details: { path: string }[] }>();
    expect(body.code).toBe('VALIDATION_FAILED');
    const paths = body.details.map((detail) => detail.path);
    expect(paths).toEqual(expect.arrayContaining(['name', 'email', 'password', 'role']));
  });

  it('refuses a client-supplied role on registration (unknown field)', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/auth/register',
      payload: { name: 'X', email: 'x@example.test', password: 'Passw0rd!', role: 'admin' },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json<{ details: { path: string; message: string }[] }>().details).toContainEqual({ path: 'role', message: 'Unknown field' });
  });

  it('rejects malformed JSON as a validation error', async () => {
    const response = await app.inject({ method: 'POST', url: '/auth/login', headers: { 'content-type': 'application/json' }, payload: '{bad' });
    expect(response.statusCode).toBe(400);
    expect(response.json<{ code: string }>().code).toBe('VALIDATION_FAILED');
  });

  it('rejects a JSON body over 1 MB with 413', async () => {
    const response = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: 'a@b.test', password: 'x'.repeat(1_100_000) } });
    expect(response.statusCode).toBe(413);
    expect(response.json<{ code: string }>().code).toBe('PAYLOAD_TOO_LARGE');
  });
});

describe('authentication and roles', () => {
  it('requires a token', async () => {
    const response = await app.inject({ method: 'GET', url: '/rooms/my' });
    expect(response.statusCode).toBe(401);
    expect(response.json<{ code: string }>().code).toBe('AUTH_REQUIRED');
  });

  it('rejects garbage, expired, wrong-audience and wrong-issuer tokens', async () => {
    const tokens = [
      'not-a-jwt',
      await token({ app_role: 'staff' }, { expiresIn: '-1m' }),
      await token({ app_role: 'staff' }, { audience: 'anon' }),
      await token({ app_role: 'staff' }, { issuer: 'https://evil.example/auth/v1' }),
    ];
    for (const value of tokens) {
      const response = await app.inject({ method: 'GET', url: '/rooms/my', headers: bearer(value) });
      expect(response.statusCode).toBe(401);
      expect(response.json<{ code: string }>().code).toBe('AUTH_TOKEN_INVALID');
    }
  });

  it('denies a valid user without the app_role claim (403)', async () => {
    const response = await app.inject({ method: 'GET', url: '/auth/me', headers: bearer(await token({})) });
    expect(response.statusCode).toBe(403);
    expect(response.json<{ code: string }>().code).toBe('FORBIDDEN');
  });

  it('ignores the reserved role claim: role=service_role does not grant admin', async () => {
    const response = await app.inject({ method: 'GET', url: '/rooms', headers: bearer(await token({ role: 'service_role', app_role: 'staff' })) });
    expect(response.statusCode).toBe(403);
  });

  it('keeps staff out of admin routes and admins out of staff routes', async () => {
    const staff = await token({ app_role: 'staff' });
    const admin = await token({ app_role: 'admin' });
    const adminRoutes = ['/rooms', '/staff', '/scans', '/audit', '/audit/verify', '/reports/summary'];
    for (const url of adminRoutes) {
      expect((await app.inject({ method: 'GET', url, headers: bearer(staff) })).statusCode).toBe(403);
    }
    expect((await app.inject({ method: 'GET', url: '/rooms/my', headers: bearer(admin) })).statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: '/scans/my', headers: bearer(admin) })).statusCode).toBe(403);
  });

  it('refuses a valid admin payload from a staff member (403)', async () => {
    const response = await app.inject({ method: 'POST', url: '/rooms', headers: bearer(await token({ app_role: 'staff' })), payload: { name: 'X', floor: 1 } });
    expect(response.statusCode).toBe(403);
  });
});

describe('request ids, CORS and rate limits', () => {
  it('returns a request id, and honours a sane incoming one', async () => {
    const generated = await app.inject({ method: 'GET', url: '/nope' });
    expect(generated.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    const echoed = await app.inject({ method: 'GET', url: '/nope', headers: { 'x-request-id': 'trace-123' } });
    expect(echoed.headers['x-request-id']).toBe('trace-123');
    const unsafe = await app.inject({ method: 'GET', url: '/nope', headers: { 'x-request-id': 'bad id\nwith newline' } });
    expect(unsafe.headers['x-request-id']).not.toContain('bad');
  });

  it('allows only listed browser origins', async () => {
    const allowed = await app.inject({ method: 'OPTIONS', url: '/rooms', headers: { origin: 'http://localhost:5173', 'access-control-request-method': 'GET' } });
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    const denied = await app.inject({ method: 'OPTIONS', url: '/rooms', headers: { origin: 'https://evil.example', 'access-control-request-method': 'GET' } });
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('sets security headers', async () => {
    const response = await app.inject({ method: 'GET', url: '/nope' });
    expect(response.headers['x-content-type-options']).toBe('nosniff');
  });

  it('limits login attempts per IP and email (5 per minute)', async () => {
    const attempt = () => app.inject({ method: 'POST', url: '/auth/login', payload: { email: 'limit@example.test', password: 'whatever1' } });
    const statuses: number[] = [];
    for (let index = 0; index < 6; index += 1) statuses.push((await attempt()).statusCode);
    expect(statuses[5]).toBe(429);
    const limited = await attempt();
    expect(limited.json<{ code: string }>().code).toBe('RATE_LIMITED');
    // Another email from the same IP has its own budget.
    const other = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: 'other@example.test', password: 'whatever1' } });
    expect(other.statusCode).not.toBe(429);
  });

  it('reports an unreachable Auth service as 503 (D-38), never as wrong credentials', async () => {
    const response = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: 'outage@example.test', password: 'whatever1' } });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ statusCode: 503, error: 'Service Unavailable', message: 'The service is temporarily unavailable. Please try again shortly.', code: 'SERVICE_UNAVAILABLE' });
  });
});
