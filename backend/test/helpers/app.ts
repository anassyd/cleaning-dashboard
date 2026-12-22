import { createClient } from '@supabase/supabase-js';
import type { FastifyInstance } from 'fastify';
import { inject } from 'vitest';
import { buildApp } from '../../src/app.js';
import { loadEnv } from '../../src/config/env.js';
import type { Database } from '../../src/lib/database.types.js';
import type { ClientFactory, Db } from '../../src/lib/supabase.js';
import type { StackContext } from '../global-setup.js';

/** The local stack, or a clear failure if it isn't running. */
export function stack(): StackContext {
  const value = inject('stack');
  if (!value) throw new Error(`Integration tests need the local Supabase stack: ${inject('stackError') ?? 'unknown error'}`);
  return value;
}

/** An app wired to the local stack. `clients` lets a test inject failures. */
export async function integrationApp(clients?: ClientFactory, options: { withAuthAdmin?: boolean } = {}): Promise<FastifyInstance> {
  const { url, anonKey, serviceRoleKey } = stack();
  const env = loadEnv({
    NODE_ENV: 'test',
    SUPABASE_URL: url,
    SUPABASE_ANON_KEY: anonKey,
    CORS_ORIGINS: 'http://localhost:5173',
    ...(options.withAuthAdmin && serviceRoleKey ? { SUPABASE_SERVICE_ROLE_KEY: serviceRoleKey } : {}),
  });
  const app = await buildApp({ env, logger: false, ...(clients ? { clients } : {}) });
  await app.ready();
  return app;
}

/** An app that never reaches Supabase (unit-level route tests). Legacy HS256 secret for signed test tokens. */
export const UNIT_JWT_SECRET = 'unit-test-secret-that-is-at-least-32-characters';
export const UNIT_SUPABASE_URL = 'http://127.0.0.1:59999';

export async function unitApp(): Promise<FastifyInstance> {
  const env = loadEnv({
    NODE_ENV: 'test',
    SUPABASE_URL: UNIT_SUPABASE_URL,
    SUPABASE_ANON_KEY: 'unit-test-anon-key-not-real',
    SUPABASE_JWT_SECRET: UNIT_JWT_SECRET,
    CORS_ORIGINS: 'http://localhost:5173',
  });
  const app = await buildApp({ env, logger: false });
  await app.ready();
  return app;
}

export function bearer(token: string): { authorization: string } {
  return { authorization: `Bearer ${token}` };
}

/** A Supabase client acting as a given user (RLS applies), for checking side effects. */
export function dbAs(token: string): Db {
  const { url, anonKey } = stack();
  return createClient<Database>(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
}

/** A unique suffix for names, so repeated runs don't collide on unique constraints. */
export function unique(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}
