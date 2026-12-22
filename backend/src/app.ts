import { randomUUID } from 'node:crypto';
import multipart from '@fastify/multipart';
import { PHOTO_MAX_BYTES } from '@cpm/shared';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import { serializerCompiler, validatorCompiler, type ZodTypeProvider } from 'fastify-type-provider-zod';
import type { Env } from './config/env.js';
import { createAuthAdmin, type AuthAdmin } from './lib/auth-admin.js';
import { createClientFactory, type ClientFactory } from './lib/supabase.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { healthRoutes } from './modules/health/health.routes.js';
import { reportsRoutes } from './modules/reports/reports.routes.js';
import { roomsRoutes } from './modules/rooms/rooms.routes.js';
import { scansRoutes } from './modules/scans/scans.routes.js';
import { schedulesRoutes } from './modules/schedules/schedules.routes.js';
import { staffRoutes } from './modules/staff/staff.routes.js';
import { authPlugin } from './plugins/auth.js';
import { errorsPlugin } from './plugins/errors.js';
import { securityPlugin } from './plugins/security.js';

export interface BuildAppOptions {
  env: Env;
  /** Override the Supabase client factory (tests use this to inject failures). */
  clients?: ClientFactory;
  logger?: FastifyServerOptions['logger'];
  /** Override the Auth-admin client (D-50). Defaults to one built from SUPABASE_SERVICE_ROLE_KEY. */
  authAdmin?: AuthAdmin;
}

/** Never logged: tokens, passwords, QR tokens, refresh tokens (rules/logging.md). */
const REDACT = [
  'req.headers.authorization',
  'req.headers.cookie',
  '*.password',
  '*.accessToken',
  '*.refreshToken',
  '*.qrToken',
  '*.token',
];

const REQUEST_ID = /^[A-Za-z0-9._-]{1,64}$/;

export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const { env } = options;

  const app = Fastify({
    logger: options.logger ?? { level: env.LOG_LEVEL, redact: { paths: REDACT, censor: '[redacted]' } },
    bodyLimit: 1024 * 1024,
    trustProxy: env.TRUST_PROXY,
    // Honour a sane incoming X-Request-Id, otherwise make one. It is returned on every response.
    requestIdHeader: false,
    genReqId: (request) => {
      const incoming = request.headers['x-request-id'];
      return typeof incoming === 'string' && REQUEST_ID.test(incoming) ? incoming : randomUUID();
    },
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.addHook('onSend', async (request, reply) => {
    reply.header('X-Request-Id', request.id);
  });

  await app.register(errorsPlugin);
  await app.register(securityPlugin, { env });
  await app.register(multipart, { limits: { fileSize: PHOTO_MAX_BYTES, files: 1, fields: 0 }, throwFileSizeLimit: true });
  await app.register(authPlugin, { env, clients: options.clients ?? createClientFactory(env) });

  await app.register(healthRoutes, { supabaseUrl: env.SUPABASE_URL, anonKey: env.SUPABASE_ANON_KEY });
  await app.register(authRoutes, { passwordResetRedirect: env.PASSWORD_RESET_REDIRECT_URL });
  await app.register(roomsRoutes, { signedUrlTtl: env.SIGNED_URL_TTL_SECONDS });
  await app.register(schedulesRoutes);
  await app.register(scansRoutes, { signedUrlTtl: env.SIGNED_URL_TTL_SECONDS });
  await app.register(reportsRoutes);
  await app.register(staffRoutes, { authAdmin: options.authAdmin ?? createAuthAdmin(env) });

  return app;
}
