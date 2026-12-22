import {
  PHOTO_MAX_BYTES,
  adminScansQuerySchema,
  idParamsSchema,
  myScansQuerySchema,
  paginatedSchema,
  scanInputSchema,
  scanResultSchema,
  scanSchema,
  syncBodySchema,
  syncResponseSchema,
} from '@cpm/shared';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { AppError } from '../../lib/app-error.js';
import { RATE_LIMITS } from '../../plugins/security.js';
import { ScansService } from './scans.service.js';

export const scansRoutes: FastifyPluginCallbackZod<{ signedUrlTtl: number }> = (app, opts, done) => {
  const scans = new ScansService(opts.signedUrlTtl, app.log);
  const staffOnly = [app.authenticate, app.requireRole('staff')];

  app.post(
    '/scans',
    { preHandler: staffOnly, schema: { body: scanInputSchema, response: { 200: scanResultSchema, 201: scanResultSchema } } },
    async (request, reply) => {
      const { created, scan } = await scans.record(request.supabase, request.body);
      return reply.status(created ? 201 : 200).send({ result: created ? 'created' : 'duplicate', scan });
    },
  );

  app.post(
    '/scans/sync',
    {
      preHandler: staffOnly,
      config: { rateLimit: RATE_LIMITS.sync },
      schema: { body: syncBodySchema, response: { 200: syncResponseSchema } },
    },
    async (request) => scans.sync(request.supabase, request.body.scans),
  );

  // multipart/form-data is validated here, not by Zod: exactly one file in the field `photo`,
  // at most 5 MB (the multipart limit throws 413), and the type comes from the bytes (415).
  app.post(
    '/scans/:id/photo',
    {
      preHandler: staffOnly,
      bodyLimit: PHOTO_MAX_BYTES + 256 * 1024,
      schema: { params: idParamsSchema, response: { 200: scanSchema } },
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
      return scans.attachPhoto(request.supabase, request.auth.userId, request.params.id, bytes);
    },
  );

  app.get(
    '/scans/my',
    { preHandler: staffOnly, schema: { querystring: myScansQuerySchema, response: { 200: paginatedSchema(scanSchema) } } },
    async (request) => scans.list(request.supabase, request.query),
  );

  app.get(
    '/scans',
    {
      preHandler: [app.authenticate, app.requireRole('admin')],
      schema: { querystring: adminScansQuerySchema, response: { 200: paginatedSchema(scanSchema) } },
    },
    async (request) => scans.list(request.supabase, request.query),
  );
  done();
};
