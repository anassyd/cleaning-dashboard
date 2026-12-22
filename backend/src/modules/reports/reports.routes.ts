import {
  auditEntrySchema,
  auditQuerySchema,
  auditVerifyResponseSchema,
  occurrenceSchema,
  overdueQuerySchema,
  paginatedSchema,
  proofQuerySchema,
  summaryQuerySchema,
  summaryResponseSchema,
  trendsQuerySchema,
  trendsResponseSchema,
} from '@cpm/shared';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { AppError } from '../../lib/app-error.js';
import { unwrap } from '../../lib/db-errors.js';
import { toUtcIso } from '../../lib/time.js';
import { proofFileName, renderProofCsv, renderProofPdf } from './proof-export.js';
import { ReportsService } from './reports.service.js';

const rawAuditPageSchema = z.object({
  total: z.number(),
  items: z.array(
    z.object({
      id: z.number(),
      action: auditEntrySchema.shape.action,
      actor: z.object({ id: z.string(), name: z.string() }),
      scanId: z.string().nullable(),
      room: z.object({ id: z.string(), name: z.string() }).nullable(),
      createdAt: z.string(),
      prevHash: z.string(),
      hash: z.string(),
    }),
  ),
});

export const reportsRoutes: FastifyPluginCallbackZod = (app, _opts, done) => {
  const reports = new ReportsService();
  const adminOnly = [app.authenticate, app.requireRole('admin')];

  app.get(
    '/reports/overdue',
    { preHandler: adminOnly, schema: { querystring: overdueQuerySchema, response: { 200: paginatedSchema(occurrenceSchema) } } },
    async (request) => reports.overdue(request.supabase, request.query),
  );

  app.get(
    '/reports/summary',
    { preHandler: adminOnly, schema: { querystring: summaryQuerySchema, response: { 200: summaryResponseSchema } } },
    async (request) => reports.summary(request.supabase, request.query.date),
  );

  app.get(
    '/reports/trends',
    {
      preHandler: adminOnly,
      schema: {
        tags: ['reports'],
        summary: 'Daily cleaning trends for the dashboard charts, with the previous period for deltas',
        querystring: trendsQuerySchema,
        response: { 200: trendsResponseSchema },
      },
    },
    async (request) => trendsResponseSchema.parse(unwrap(await request.supabase.rpc('report_trends', { p_days: request.query.days }))),
  );

  // A file download, not JSON: there is no response schema. The query is validated by Zod.
  app.get(
    '/reports/proof',
    { preHandler: adminOnly, schema: { querystring: proofQuerySchema } },
    async (request, reply) => {
      const { roomId, from, to, format } = request.query;
      const data = await reports.proofData(request.supabase, request.auth.userId, roomId, from, to);
      const fileName = proofFileName(data, format);
      reply.header('Content-Disposition', `attachment; filename="${fileName}"`).header('Cache-Control', 'no-store');
      if (format === 'csv') return reply.type('text/csv; charset=utf-8').send(renderProofCsv(data));
      return reply.type('application/pdf').send(await renderProofPdf(data));
    },
  );

  app.get(
    '/audit',
    { preHandler: adminOnly, schema: { querystring: auditQuerySchema, response: { 200: paginatedSchema(auditEntrySchema) } } },
    async (request) => {
      const { page, pageSize, roomId, userId, from, to, action } = request.query;
      if (from && to && to < from) {
        throw AppError.of('VALIDATION_FAILED', undefined, [{ path: 'querystring.to', message: 'to must not be before from' }]);
      }
      const raw = rawAuditPageSchema.parse(
        unwrap(
          await request.supabase.rpc('list_audit', {
            ...(roomId ? { p_room: roomId } : {}),
            ...(userId ? { p_user: userId } : {}),
            ...(from ? { p_from: from } : {}),
            ...(to ? { p_to: to } : {}),
            ...(action ? { p_action: action } : {}),
            p_page: page,
            p_page_size: pageSize,
          }),
        ),
      );
      return {
        items: raw.items.map((item) => ({ ...item, createdAt: toUtcIso(item.createdAt) })),
        page,
        pageSize,
        total: raw.total,
      };
    },
  );

  app.get(
    '/audit/verify',
    { preHandler: adminOnly, schema: { response: { 200: auditVerifyResponseSchema } } },
    async (request) => reports.verify(request.supabase),
  );
  done();
};
