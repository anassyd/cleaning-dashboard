import {
  forgotPasswordBodySchema,
  loginBodySchema,
  messageResponseSchema,
  profileSchema,
  refreshBodySchema,
  registerBodySchema,
  registerResponseSchema,
  sessionSchema,
} from '@cpm/shared';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { RATE_LIMITS } from '../../plugins/security.js';
import { AuthService } from './auth.service.js';

const FORGOT_MESSAGE = 'If an account exists for this email, a reset link has been sent.';

/** Login is limited per IP and email, so one address can't be brute-forced from many requests. */
function loginKey(request: FastifyRequest): string {
  const email = (request.body as { email?: unknown } | undefined)?.email;
  return `${request.ip}:${typeof email === 'string' ? email.toLowerCase() : ''}`;
}

export const authRoutes: FastifyPluginCallbackZod<{ passwordResetRedirect: string | undefined }> = (app, opts, done) => {
  const service = new AuthService(app.clients, app.log, opts.passwordResetRedirect);

  app.post(
    '/auth/register',
    {
      config: { rateLimit: RATE_LIMITS.register },
      schema: { body: registerBodySchema, response: { 201: registerResponseSchema } },
    },
    async (request, reply) => reply.status(201).send(await service.register(request.body)),
  );

  app.post(
    '/auth/login',
    {
      config: { rateLimit: { ...RATE_LIMITS.login, hook: 'preHandler', keyGenerator: loginKey } },
      schema: { body: loginBodySchema, response: { 200: sessionSchema } },
    },
    async (request) => service.login(request.body),
  );

  app.post(
    '/auth/forgot-password',
    {
      config: { rateLimit: RATE_LIMITS.forgotPassword },
      schema: { body: forgotPasswordBodySchema, response: { 202: messageResponseSchema } },
    },
    async (request, reply) => {
      await service.forgotPassword(request.body.email);
      return reply.status(202).send({ message: FORGOT_MESSAGE });
    },
  );

  app.get(
    '/auth/me',
    { preHandler: [app.authenticate], schema: { response: { 200: profileSchema } } },
    async (request) => service.me(request.supabase, request.auth.userId, request.auth.email),
  );

  app.post(
    '/auth/refresh',
    {
      config: { rateLimit: RATE_LIMITS.login },
      schema: { body: refreshBodySchema, response: { 200: sessionSchema } },
    },
    async (request) => service.refresh(request.body.refreshToken),
  );

  app.post(
    '/auth/logout',
    { preHandler: [app.authenticate], schema: { response: { 204: z.null() } } },
    async (request, reply) => {
      await service.logout(request.auth.accessToken);
      return reply.status(204).send(null);
    },
  );
  done();
};
