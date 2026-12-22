import { idParamsSchema, scheduleSchema, updateScheduleBodySchema } from '@cpm/shared';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { SchedulesService } from './schedules.service.js';

export const schedulesRoutes: FastifyPluginCallbackZod = (app, _opts, done) => {
  const schedules = new SchedulesService();

  app.patch(
    '/schedules/:id',
    {
      preHandler: [app.authenticate, app.requireRole('admin')],
      schema: { params: idParamsSchema, body: updateScheduleBodySchema, response: { 200: scheduleSchema } },
    },
    async (request) => schedules.update(request.supabase, request.params.id, request.body),
  );
  done();
};
