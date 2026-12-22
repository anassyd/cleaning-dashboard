import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

const healthSchema = z.object({ status: z.enum(['ok', 'error']), db: z.enum(['ok', 'error']) });

/** GET /health (public): the API is up, and the database API answers. No details are exposed. */
export const healthRoutes: FastifyPluginCallbackZod<{ supabaseUrl: string; anonKey: string }> = (app, opts, done) => {
  app.get(
    '/health',
    { config: { rateLimit: { max: 60, timeWindow: '1 minute' } }, schema: { response: { 200: healthSchema, 503: healthSchema } } },
    async (request, reply) => {
      let db: 'ok' | 'error' = 'error';
      try {
        const response = await fetch(`${opts.supabaseUrl}/rest/v1/`, {
          headers: { apikey: opts.anonKey },
          signal: AbortSignal.timeout(2000),
        });
        db = response.ok ? 'ok' : 'error';
      } catch (error: unknown) {
        request.log.warn({ reason: error instanceof Error ? error.name : 'unknown' }, 'health check: database API unreachable');
      }
      return reply.status(db === 'ok' ? 200 : 503).send({ status: db === 'ok' ? 'ok' : 'error', db });
    },
  );
  done();
};
