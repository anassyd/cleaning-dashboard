import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';
import { SignJWT } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.js';
import { loadEnv } from '../../src/config/env.js';

/**
 * Q-38 / D-38: when Supabase doesn't answer, the API fails fast with 503 and never repeats a
 * request on its own. The full app runs against a "black hole" upstream that accepts connections
 * and never responds, and against a closed port. Tokens use the legacy HS256 path, so no JWKS call.
 */
const SECRET = 'outage-test-secret-that-is-at-least-32-characters';
const TIMEOUT_MS = 300;

let blackHole: Server;
let blackHoleUrl: string;
const seen: string[] = [];

async function appFor(url: string): Promise<FastifyInstance> {
  const env = loadEnv({
    NODE_ENV: 'test',
    SUPABASE_URL: url,
    SUPABASE_ANON_KEY: 'outage-test-anon-key-not-real',
    SUPABASE_JWT_SECRET: SECRET,
    DB_TIMEOUT_MS: String(TIMEOUT_MS),
  });
  const app = await buildApp({ env, logger: false });
  await app.ready();
  return app;
}

async function token(url: string, role: 'staff' | 'admin'): Promise<string> {
  return new SignJWT({ app_role: role })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(randomUUID())
    .setIssuer(`${url}/auth/v1`)
    .setAudience('authenticated')
    .setExpirationTime('5m')
    .sign(new TextEncoder().encode(SECRET));
}

function hits(fragment: string): number {
  return seen.filter((path) => path.includes(fragment)).length;
}

let app: FastifyInstance;
let staff: string;
let admin: string;

beforeAll(async () => {
  blackHole = createServer((request: IncomingMessage) => {
    seen.push(request.url ?? '');
    // Never answer: the API's time limit must end the request.
  });
  await new Promise<void>((resolve) => {
    blackHole.listen(0, '127.0.0.1', resolve);
  });
  blackHoleUrl = `http://127.0.0.1:${(blackHole.address() as AddressInfo).port}`;
  app = await appFor(blackHoleUrl);
  staff = await token(blackHoleUrl, 'staff');
  admin = await token(blackHoleUrl, 'admin');
});

afterAll(async () => {
  await app.close();
  blackHole.closeAllConnections();
  await new Promise<void>((resolve) => {
    blackHole.close(() => {
      resolve();
    });
  });
});

const expected503 = { statusCode: 503, error: 'Service Unavailable', message: 'The service is temporarily unavailable. Please try again shortly.', code: 'SERVICE_UNAVAILABLE' };

describe('Supabase does not answer (time limit)', () => {
  it('a read fails fast with 503', async () => {
    const started = Date.now();
    const response = await app.inject({ method: 'GET', url: '/rooms/my', headers: { authorization: `Bearer ${staff}` } });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual(expected503);
    expect(Date.now() - started).toBeLessThan(TIMEOUT_MS + 1500);
  });

  it('a read that the library could retry (a GET) is sent once: retries are off', async () => {
    const before = hits('/rest/v1/rooms');
    const response = await app.inject({ method: 'GET', url: '/rooms', headers: { authorization: `Bearer ${admin}` } });
    expect(response.statusCode).toBe(503);
    expect(hits('/rest/v1/rooms') - before).toBe(1);
  });

  it('a scan write is sent exactly once and answered with 503 (the client retries safely by scanId)', async () => {
    const before = hits('/rest/v1/rpc/record_scan');
    const response = await app.inject({
      method: 'POST',
      url: '/scans',
      headers: { authorization: `Bearer ${staff}` },
      payload: { scanId: randomUUID(), qrToken: 't'.repeat(43), scannedAt: new Date().toISOString() },
    });
    expect(response.statusCode).toBe(503);
    // Give a hypothetical retry time to happen before counting.
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(hits('/rest/v1/rpc/record_scan') - before).toBe(1);
  });

  it('a sync batch is sent once and the whole request is 503, so the client keeps its queue', async () => {
    const before = hits('/rest/v1/rpc/sync_scans');
    const response = await app.inject({
      method: 'POST',
      url: '/scans/sync',
      headers: { authorization: `Bearer ${staff}` },
      payload: { scans: [{ scanId: randomUUID(), qrToken: 't'.repeat(43), scannedAt: new Date().toISOString() }] },
    });
    expect(response.statusCode).toBe(503);
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(hits('/rest/v1/rpc/sync_scans') - before).toBe(1);
  });

  it('Auth not answering is a 503, not "invalid credentials"', async () => {
    const response = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: 'someone@example.test', password: 'whatever1' } });
    expect(response.statusCode).toBe(503);
    expect(response.json<{ code: string }>().code).toBe('SERVICE_UNAVAILABLE');
  });

  it('the health check reports the database as down', async () => {
    const response = await app.inject({ method: 'GET', url: '/health' });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ status: 'error', db: 'error' });
  });
});

describe('Supabase refuses the connection', () => {
  it('answers 503 quickly', async () => {
    const closed = 'http://127.0.0.1:59998';
    const refusedApp = await appFor(closed);
    try {
      const started = Date.now();
      const response = await refusedApp.inject({ method: 'GET', url: '/rooms/my', headers: { authorization: `Bearer ${await token(closed, 'staff')}` } });
      expect(response.statusCode).toBe(503);
      expect(Date.now() - started).toBeLessThan(1500);
    } finally {
      await refusedApp.close();
    }
  });
});
