import { z } from 'zod';
import { ERROR_CODES } from '../errors.js';
import {
  dateSchema,
  datetimeInputSchema,
  datetimeSchema,
  paginationQueryShape,
  personRefSchema,
  roomRefSchema,
  uuidSchema,
} from './common.js';

export const checklistItemSchema = z.strictObject({
  key: z.string().min(1).max(50),
  label: z.string().min(1).max(100),
  checked: z.boolean(),
});
export type ChecklistItem = z.infer<typeof checklistItemSchema>;

/** One scan as the client sends it (POST /scans and each item of POST /scans/sync). */
export const scanInputSchema = z.strictObject({
  scanId: uuidSchema,
  qrToken: z.string().min(20).max(128),
  scannedAt: datetimeInputSchema,
  /** Device clock minus server clock at the last online response (D-17). Only sets clockSuspicious. */
  clientClockOffsetMs: z.number().int().min(-86_400_000).max(86_400_000).optional(),
  checklist: z.array(checklistItemSchema).max(20).optional(),
  /** The checklist template version shown when the scan was made (D-37). Checked against that version. */
  checklistVersion: z.number().int().min(1).optional(),
});
export type ScanInput = z.infer<typeof scanInputSchema>;

export const syncBodySchema = z.strictObject({
  scans: z.array(scanInputSchema).min(1).max(100),
});
export type SyncBody = z.infer<typeof syncBodySchema>;

export const scanSchema = z.object({
  id: uuidSchema,
  room: roomRefSchema,
  user: personRefSchema,
  scannedAt: datetimeSchema,
  syncedAt: datetimeSchema,
  clockSuspicious: z.boolean(),
  checklist: z.array(checklistItemSchema).nullable(),
  /** The template version the checklist snapshot was made with, or null (D-37). */
  checklistVersion: z.number().int().nullable(),
  /** A short-lived signed URL, never the storage path. */
  photoUrl: z.string().nullable(),
  withinWindow: z.boolean(),
});
export type Scan = z.infer<typeof scanSchema>;

export const scanResultSchema = z.object({
  result: z.enum(['created', 'duplicate']),
  scan: scanSchema,
});

export const syncItemErrorSchema = z.object({
  statusCode: z.number().int(),
  error: z.string(),
  message: z.string(),
  code: z.enum(ERROR_CODES),
});

export const syncResultSchema = z.discriminatedUnion('result', [
  z.object({ scanId: uuidSchema, result: z.literal('created'), scan: scanSchema }),
  z.object({ scanId: uuidSchema, result: z.literal('duplicate'), scan: scanSchema }),
  z.object({ scanId: uuidSchema, result: z.literal('rejected'), error: syncItemErrorSchema }),
]);
export type SyncResult = z.infer<typeof syncResultSchema>;

export const syncResponseSchema = z.object({
  results: z.array(syncResultSchema),
  serverTime: datetimeSchema,
});

export const myScansQuerySchema = z.strictObject({
  ...paginationQueryShape,
  from: dateSchema.optional(),
  to: dateSchema.optional(),
});

export const adminScansQuerySchema = z.strictObject({
  ...paginationQueryShape,
  roomId: uuidSchema.optional(),
  userId: uuidSchema.optional(),
  from: dateSchema.optional(),
  to: dateSchema.optional(),
});

/** Photo upload limits (Q-13, D-21). */
export const PHOTO_MAX_BYTES = 5 * 1024 * 1024;
export const PHOTO_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
