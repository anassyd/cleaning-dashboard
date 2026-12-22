import { z } from 'zod';
import {
  dateSchema,
  datetimeSchema,
  frequencySchema,
  paginationQueryShape,
  personRefSchema,
  roomRefSchema,
  timeHHmmSchema,
  uuidSchema,
} from './common.js';

/** Longest report period (API_SPECIFICATION §6). */
export const MAX_REPORT_DAYS = 93;

export const overdueQuerySchema = z.strictObject({
  ...paginationQueryShape,
  from: dateSchema,
  to: dateSchema,
  roomId: uuidSchema.optional(),
  userId: uuidSchema.optional(),
  status: z.enum(['overdue', 'missed']).optional(),
});

export const occurrenceSchema = z.object({
  date: dateSchema,
  schedule: z.object({
    id: uuidSchema,
    windowStart: timeHHmmSchema,
    windowEnd: timeHHmmSchema,
    frequency: frequencySchema,
  }),
  room: roomRefSchema,
  assignedTo: personRefSchema,
  status: z.enum(['overdue', 'missed']),
  lateScan: z.object({ id: uuidSchema, scannedAt: datetimeSchema }).nullable(),
});
export type Occurrence = z.infer<typeof occurrenceSchema>;

export const proofQuerySchema = z.strictObject({
  roomId: uuidSchema,
  from: dateSchema,
  to: dateSchema,
  format: z.enum(['csv', 'pdf']),
});

export const summaryQuerySchema = z.strictObject({ date: dateSchema.optional() });

export const summaryResponseSchema = z.object({
  date: dateSchema,
  cleaningsToday: z.number().int().min(0),
  scheduledToday: z.number().int().min(0),
  overdueRooms: z.number().int().min(0),
  missedRooms: z.number().int().min(0),
  staffOnDuty: z.number().int().min(0),
});
export type Summary = z.infer<typeof summaryResponseSchema>;

// ---------- Trends (dashboard charts) ----------

export const TREND_DAY_OPTIONS = [7, 14, 30] as const;

export const trendsQuerySchema = z.strictObject({
  days: z.coerce
    .number()
    .int()
    .refine((value) => (TREND_DAY_OPTIONS as readonly number[]).includes(value), { message: 'days must be 7, 14 or 30' })
    .default(14)
    .describe('Length of the period in days, ending today (facility time zone)'),
});

const trendCountsShape = {
  scheduled: z.number().int().min(0),
  done: z.number().int().min(0).describe('Scanned inside the window'),
  late: z.number().int().min(0).describe('Not done in the window, scanned later the same day'),
  missed: z.number().int().min(0).describe('Window ended with no scan that day (overdue or missed)'),
  onTimeRate: z.number().min(0).max(1).nullable().describe('done / (done + late + missed); null when nothing closed'),
};

export const trendPointSchema = z.object({ date: dateSchema, ...trendCountsShape });
export type TrendPoint = z.infer<typeof trendPointSchema>;

export const trendTotalsSchema = z.object(trendCountsShape);
export type TrendTotals = z.infer<typeof trendTotalsSchema>;

export const trendsResponseSchema = z.object({
  days: z.number().int(),
  from: dateSchema,
  to: dateSchema,
  series: z.array(trendPointSchema),
  totals: trendTotalsSchema,
  previous: trendTotalsSchema.describe('Totals of the previous period of the same length'),
  today: z
    .array(
      z.object({
        scheduleId: uuidSchema,
        room: z.object({ id: uuidSchema, name: z.string(), floor: z.number().int() }),
        assignedTo: personRefSchema,
        windowStart: timeHHmmSchema,
        windowEnd: timeHHmmSchema,
        status: z.enum(['done', 'late', 'overdue', 'due']),
      }),
    )
    .describe("Today's occurrences in window order"),
});
export type TodayOccurrence = TrendsResponse['today'][number];
export type TrendsResponse = z.infer<typeof trendsResponseSchema>;

// ---------- Audit ----------

export const auditActionSchema = z.enum([
  'scan_created',
  'photo_attached',
  'room_created',
  'room_updated',
  'qr_regenerated',
  'schedule_created',
  'schedule_updated',
  'staff_created',
  'staff_updated',
  'checklist_published',
]);

export const auditQuerySchema = z.strictObject({
  ...paginationQueryShape,
  roomId: uuidSchema.optional(),
  userId: uuidSchema.optional(),
  from: dateSchema.optional(),
  to: dateSchema.optional(),
  action: auditActionSchema.optional(),
});

export const auditEntrySchema = z.object({
  id: z.number().int(),
  action: auditActionSchema,
  actor: personRefSchema,
  scanId: uuidSchema.nullable(),
  room: z.object({ id: uuidSchema, name: z.string() }).nullable(),
  createdAt: datetimeSchema,
  prevHash: z.string(),
  hash: z.string(),
});
export type AuditEntry = z.infer<typeof auditEntrySchema>;

export const auditVerifyResponseSchema = z.object({
  valid: z.boolean(),
  checkedEntries: z.number().int().min(0),
  headId: z.number().int().nullable(),
  headHash: z.string().nullable(),
  firstInvalidId: z.number().int().nullable(),
  reason: z.enum(['SEQUENCE_GAP', 'PREV_HASH_MISMATCH', 'HASH_MISMATCH', 'SCAN_MISMATCH', 'SCAN_UNAUDITED']).nullable(),
  verifiedAt: datetimeSchema,
});
export type AuditVerifyResult = z.infer<typeof auditVerifyResponseSchema>;
