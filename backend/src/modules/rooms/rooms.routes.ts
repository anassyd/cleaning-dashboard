import {
  PHOTO_MAX_BYTES,
  createRoomBodySchema,
  createScheduleBodySchema,
  idParamsSchema,
  listRoomsQuerySchema,
  myRoomsQuerySchema,
  myRoomsResponseSchema,
  paginatedSchema,
  roomAdminSchema,
  roomChecklistSchema,
  roomDetailSchema,
  scheduleSchema,
  updateRoomBodySchema,
  updateRoomChecklistBodySchema,
} from '@cpm/shared';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { AppError } from '../../lib/app-error.js';
import { SchedulesService } from '../schedules/schedules.service.js';
import { RoomsService } from './rooms.service.js';


export const roomsRoutes: FastifyPluginCallbackZod<{ signedUrlTtl: number }> = (app, opts, done) => {
  const rooms = new RoomsService(opts.signedUrlTtl, app.log);
  const schedules = new SchedulesService();
  const staffOnly = [app.authenticate, app.requireRole('staff')];
  const adminOnly = [app.authenticate, app.requireRole('admin')];

  app.get(
    '/rooms/my',
    { preHandler: staffOnly, schema: { querystring: myRoomsQuerySchema, response: { 200: myRoomsResponseSchema } } },
    async (request) => rooms.myRooms(request.supabase, request.query),
  );

  app.get(
    '/rooms',
    { preHandler: adminOnly, schema: { querystring: listRoomsQuerySchema, response: { 200: paginatedSchema(roomAdminSchema) } } },
    async (request) => rooms.list(request.supabase, request.query),
  );

  app.get(
    '/rooms/:id',
    { preHandler: adminOnly, schema: { params: idParamsSchema, response: { 200: roomDetailSchema } } },
    async (request) => rooms.get(request.supabase, request.params.id),
  );

  app.post(
    '/rooms',
    { preHandler: adminOnly, schema: { body: createRoomBodySchema, response: { 201: roomAdminSchema } } },
    async (request, reply) => reply.status(201).send(await rooms.create(request.supabase, request.body)),
  );

  app.patch(
    '/rooms/:id',
    { preHandler: adminOnly, schema: { params: idParamsSchema, body: updateRoomBodySchema, response: { 200: roomAdminSchema } } },
    async (request) => rooms.update(request.supabase, request.params.id, request.body),
  );

  // Room photo (D-44). multipart/form-data is validated here, not by Zod: exactly one file in the
  // field `photo`, at most 5 MB (the multipart limit throws 413), the type comes from the bytes (415).
  app.post(
    '/rooms/:id/photo',
    {
      preHandler: adminOnly,
      bodyLimit: PHOTO_MAX_BYTES + 256 * 1024,
      schema: { params: idParamsSchema, response: { 200: roomAdminSchema } },
    },
    async (request) => {
      const file = await request.file({ limits: { fileSize: PHOTO_MAX_BYTES, files: 1, fields: 0 } });
      if (file?.fieldname !== 'photo') {
        throw AppError.of('VALIDATION_FAILED', undefined, [{ path: 'photo', message: 'Send one file in the field "photo"' }]);
      }
      const bytes = await file.toBuffer();
      if (bytes.length === 0) {
        throw AppError.of('VALIDATION_FAILED', undefined, [{ path: 'photo', message: 'The file is empty' }]);
      }
      return rooms.setPhoto(request.supabase, request.params.id, bytes);
    },
  );

  app.delete(
    '/rooms/:id/photo',
    { preHandler: adminOnly, schema: { params: idParamsSchema, response: { 200: roomAdminSchema } } },
    async (request) => rooms.removePhoto(request.supabase, request.params.id),
  );

  // Per-room checklist (D-51). PUT publishes a new version; an empty list resets to the global template.
  app.get(
    '/rooms/:id/checklist',
    { preHandler: adminOnly, schema: { params: idParamsSchema, response: { 200: roomChecklistSchema } } },
    async (request) => rooms.getChecklist(request.supabase, request.params.id),
  );

  app.put(
    '/rooms/:id/checklist',
    {
      preHandler: adminOnly,
      schema: { params: idParamsSchema, body: updateRoomChecklistBodySchema, response: { 200: roomChecklistSchema } },
    },
    async (request) => rooms.publishChecklist(request.supabase, request.params.id, request.body),
  );

  app.post(
    '/rooms/:id/schedules',
    {
      preHandler: adminOnly,
      schema: { params: idParamsSchema, body: createScheduleBodySchema, response: { 201: scheduleSchema } },
    },
    async (request, reply) => reply.status(201).send(await schedules.create(request.supabase, request.params.id, request.body)),
  );

  done();
};
