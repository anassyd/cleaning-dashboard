import { roleSchema, type Role } from '@cpm/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import { createRemoteJWKSet, decodeProtectedHeader, jwtVerify, type JWTPayload } from 'jose';
import { z } from 'zod';
import type { Env } from '../config/env.js';
import { AppError } from '../lib/app-error.js';
import type { ClientFactory, Db } from '../lib/supabase.js';

export interface AuthContext {
  userId: string;
  email: string;
  role: Role;
  accessToken: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    /** Set by `app.authenticate`. Only read it on routes that use that guard. */
    auth: AuthContext;
    /** A Supabase client with the caller's JWT (RLS applies). Set by `app.authenticate`. */
    supabase: Db;
  }
  interface FastifyInstance {
    authenticate: (request: FastifyRequest) => Promise<void>;
    requireRole: (role: Role) => (request: FastifyRequest) => Promise<void>;
    clients: ClientFactory;
  }
}

const claimsSchema = z.object({
  sub: z.uuid(),
  email: z.string().optional(),
  app_role: z.unknown().optional(),
});

/**
 * Verifies Supabase access tokens: signature (JWKS for asymmetric keys, or the legacy HS256 secret),
 * expiry, issuer and `aud = authenticated`. The role comes from the custom `app_role` claim.
 * The reserved `role` claim is never used for authorization (AUTH rules).
 */
export const authPlugin = fp((app: FastifyInstance, opts: { env: Env; clients: ClientFactory }, done: (error?: Error) => void) => {
  const issuer = opts.env.SUPABASE_JWT_ISSUER ?? `${opts.env.SUPABASE_URL}/auth/v1`;
  const jwks = createRemoteJWKSet(new URL(`${opts.env.SUPABASE_URL}/auth/v1/.well-known/jwks.json`));
  const legacySecret = opts.env.SUPABASE_JWT_SECRET ? new TextEncoder().encode(opts.env.SUPABASE_JWT_SECRET) : null;

  async function verify(token: string): Promise<JWTPayload> {
    const options = { issuer, audience: 'authenticated' };
    const { alg } = decodeProtectedHeader(token);
    if (alg === 'HS256') {
      if (!legacySecret) throw new Error('HS256 token but no legacy secret configured');
      return (await jwtVerify(token, legacySecret, { ...options, algorithms: ['HS256'] })).payload;
    }
    return (await jwtVerify(token, jwks, { ...options, algorithms: ['ES256', 'RS256'] })).payload;
  }

  app.decorate('clients', opts.clients);
  app.decorateRequest('auth', null as unknown as AuthContext);
  app.decorateRequest('supabase', null as unknown as Db);

  app.decorate('authenticate', async (request: FastifyRequest) => {
    const header = request.headers.authorization;
    const match = header ? /^Bearer\s+(\S+)$/i.exec(header) : null;
    const token = match?.[1];
    if (!token) throw AppError.of('AUTH_REQUIRED');

    let payload: JWTPayload;
    try {
      payload = await verify(token);
    } catch (error: unknown) {
      request.log.info({ reason: error instanceof Error ? error.name : 'unknown' }, 'token rejected');
      throw AppError.of('AUTH_TOKEN_INVALID');
    }

    const claims = claimsSchema.safeParse(payload);
    if (!claims.success) throw AppError.of('AUTH_TOKEN_INVALID');
    // A valid user without the app_role claim has no role in this system: deny (403).
    const role = roleSchema.safeParse(claims.data.app_role);
    if (!role.success) throw AppError.of('FORBIDDEN');

    request.auth = { userId: claims.data.sub, email: claims.data.email ?? '', role: role.data, accessToken: token };
    request.supabase = opts.clients.user(token);
  });

  // Runs after `authenticate`. The database checks the role again (RLS and SQL functions).
  app.decorate('requireRole', (role: Role) => (request: FastifyRequest) =>
    request.auth.role === role ? Promise.resolve() : Promise.reject(AppError.of('FORBIDDEN')),
  );

  done();
});
