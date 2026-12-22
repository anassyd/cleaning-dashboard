import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';
import type { Env } from '../config/env.js';
import { AppError } from '../lib/app-error.js';

/** Route-level limits (API_SPECIFICATION §7). Spread into a route's `config`. */
export const RATE_LIMITS = {
  login: { max: 5, timeWindow: '1 minute' },
  register: { max: 5, timeWindow: '1 minute' },
  forgotPassword: { max: 3, timeWindow: '1 minute' },
  sync: { max: 30, timeWindow: '1 minute' },
} as const;

/**
 * Helmet, a CORS allow-list from env (no wildcard), and a global rate limit.
 * Browser clients (the dashboard) need an allow-listed origin. Requests without an Origin header
 * (the mobile app, server-to-server) are not affected by CORS.
 */
export const securityPlugin = fp(async (app: FastifyInstance, opts: { env: Env }) => {
  await app.register(helmet, { global: true });

  const allowed = new Set(opts.env.CORS_ORIGINS);
  await app.register(cors, {
    origin: (origin, callback) => {
      callback(null, origin === undefined || allowed.has(origin));
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type', 'X-Request-Id'],
    exposedHeaders: ['X-Request-Id', 'Content-Disposition'],
    credentials: false,
    maxAge: 600,
  });

  await app.register(rateLimit, {
    global: true,
    max: 120,
    timeWindow: '1 minute',
    errorResponseBuilder: (_request, context) =>
      AppError.of('RATE_LIMITED', `Too many requests. Try again in ${context.after}.`),
  });
});
