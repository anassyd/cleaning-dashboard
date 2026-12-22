import {
  createStaffBodySchema,
  idParamsSchema,
  staffItemSchema,
  staffQuerySchema,
  staffResponseSchema,
  updateStaffBodySchema,
} from '@cpm/shared';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import type { AuthAdmin } from '../../lib/auth-admin.js';
import { StaffService } from './staff.service.js';

export const staffRoutes: FastifyPluginCallbackZod<{ authAdmin: AuthAdmin }> = (app, opts, done) => {
  const staff = new StaffService(opts.authAdmin, app.log);
  const adminOnly = [app.authenticate, app.requireRole('admin')];

  app.get(
    '/staff',
    { preHandler: adminOnly, schema: { querystring: staffQuerySchema, response: { 200: staffResponseSchema } } },
    async (request) => staff.list(request.supabase, request.query),
  );

  app.post(
    '/staff',
    { preHandler: adminOnly, schema: { body: createStaffBodySchema, response: { 201: staffItemSchema } } },
    async (request, reply) => reply.status(201).send(await staff.create(request.supabase, request.body)),
  );

  app.patch(
    '/staff/:id',
    { preHandler: adminOnly, schema: { params: idParamsSchema, body: updateStaffBodySchema, response: { 200: staffItemSchema } } },
    async (request) => staff.update(request.supabase, request.params.id, request.body),
  );
  done();
};
