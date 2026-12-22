import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bearer, integrationApp, stack, unique } from '../helpers/app.js';

let app: FastifyInstance;
beforeAll(async () => {
  app = await integrationApp();
});
afterAll(async () => {
  await app.close();
});

describe('POST /auth/register', () => {
  it('creates a staff account and returns a session (email confirmation is off, D-09)', async () => {
    const email = `new-${unique()}@example.test`;
    const response = await app.inject({ method: 'POST', url: '/auth/register', payload: { name: '  New Person ', email: email.toUpperCase(), password: 'Passw0rd' } });
    expect(response.statusCode).toBe(201);
    const body = response.json<{ user: { email: string; name: string; role: string }; session: { accessToken: string; user: { role: string } } | null; emailConfirmationRequired: boolean }>();
    expect(body.user).toMatchObject({ email, name: 'New Person', role: 'staff' });
    expect(body.session?.user.role).toBe('staff');
    expect(body.emailConfirmationRequired).toBe(false);

    // The new token works and carries the staff role.
    const me = await app.inject({ method: 'GET', url: '/auth/me', headers: bearer(body.session?.accessToken ?? '') });
    expect(me.statusCode).toBe(200);
    expect(me.json<{ role: string }>().role).toBe('staff');
  });

  it('answers an existing email with a generic 409', async () => {
    const response = await app.inject({ method: 'POST', url: '/auth/register', payload: { name: 'Dup', email: 'staff@cleaningplan.test', password: 'Passw0rd' } });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code: 'EMAIL_UNAVAILABLE', message: 'This email cannot be used to register.' });
  });

  it('enforces the password policy (letter and digit, 8–72)', async () => {
    const response = await app.inject({ method: 'POST', url: '/auth/register', payload: { name: 'Weak', email: `weak-${unique()}@example.test`, password: 'onlyletters' } });
    expect(response.statusCode).toBe(400);
    expect(response.json<{ details: { path: string }[] }>().details.map((detail) => detail.path)).toContain('password');
  });
});

describe('POST /auth/login', () => {
  it('returns a session with the role from the profile', async () => {
    const response = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: 'admin@cleaningplan.test', password: 'Admin-Demo-2026' } });
    expect(response.statusCode).toBe(200);
    const body = response.json<{ accessToken: string; refreshToken: string; expiresAt: number; tokenType: string; user: { role: string; name: string } }>();
    expect(body.tokenType).toBe('bearer');
    expect(body.user).toMatchObject({ role: 'admin', name: 'Admin Demo' });
    expect(body.expiresAt).toBeGreaterThan(Date.now() / 1000);
  });

  it('gives the same answer for a wrong password and an unknown email (no enumeration)', async () => {
    const wrong = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: 'staff2@cleaningplan.test', password: 'Wrong-pass1' } });
    const unknown = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: `nobody-${unique()}@example.test`, password: 'Wrong-pass1' } });
    expect(wrong.statusCode).toBe(401);
    expect(unknown.statusCode).toBe(401);
    expect(wrong.json()).toEqual(unknown.json());
    expect(wrong.json<{ code: string }>().code).toBe('INVALID_CREDENTIALS');
  });
});

describe('POST /auth/forgot-password', () => {
  it('always answers 202 with the same message', async () => {
    const known = await app.inject({ method: 'POST', url: '/auth/forgot-password', payload: { email: 'staff4@cleaningplan.test' } });
    const unknown = await app.inject({ method: 'POST', url: '/auth/forgot-password', payload: { email: `ghost-${unique()}@example.test` } });
    expect(known.statusCode).toBe(202);
    expect(unknown.statusCode).toBe(202);
    expect(known.json()).toEqual(unknown.json());
  });

  it('validates the email', async () => {
    const response = await app.inject({ method: 'POST', url: '/auth/forgot-password', payload: { email: 'nope' } });
    expect(response.statusCode).toBe(400);
  });
});

describe('GET /auth/me', () => {
  it('returns the caller profile with the role', async () => {
    const response = await app.inject({ method: 'GET', url: '/auth/me', headers: bearer(stack().staff1.token) });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ id: stack().staff1.id, email: 'staff@cleaningplan.test', role: 'staff' });
  });

  it('is 401 without a token', async () => {
    expect((await app.inject({ method: 'GET', url: '/auth/me' })).statusCode).toBe(401);
  });
});

describe('POST /auth/refresh and /auth/logout', () => {
  it('refreshes a session, and after logout that session cannot be refreshed', async () => {
    const login = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: 'staff3@cleaningplan.test', password: 'Staff-Demo-2026' } });
    const session = login.json<{ accessToken: string; refreshToken: string }>();

    const refreshed = await app.inject({ method: 'POST', url: '/auth/refresh', payload: { refreshToken: session.refreshToken } });
    expect(refreshed.statusCode).toBe(200);
    const next = refreshed.json<{ accessToken: string; refreshToken: string; user: { role: string } }>();
    expect(next.user.role).toBe('staff');
    expect(next.refreshToken).not.toBe(session.refreshToken);

    const logout = await app.inject({ method: 'POST', url: '/auth/logout', headers: bearer(next.accessToken) });
    expect(logout.statusCode).toBe(204);

    const afterLogout = await app.inject({ method: 'POST', url: '/auth/refresh', payload: { refreshToken: next.refreshToken } });
    expect(afterLogout.statusCode).toBe(401);
    expect(afterLogout.json<{ code: string }>().code).toBe('AUTH_TOKEN_INVALID');
  });

  it('rejects a made-up refresh token', async () => {
    const response = await app.inject({ method: 'POST', url: '/auth/refresh', payload: { refreshToken: 'not-a-real-token' } });
    expect(response.statusCode).toBe(401);
  });

  it('requires authentication to log out', async () => {
    expect((await app.inject({ method: 'POST', url: '/auth/logout' })).statusCode).toBe(401);
  });
});
