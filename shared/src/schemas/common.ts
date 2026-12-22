import { z } from 'zod';
import { ERROR_CODES } from '../errors.js';

export const uuidSchema = z.uuid();
/** Request timestamps: ISO-8601 with an offset (devices may send local offsets). */
export const datetimeInputSchema = z.iso.datetime({ offset: true });
/** Response timestamps: always UTC with `Z`. */
export const datetimeSchema = z.iso.datetime();
/** Dates in the facility time zone. */
export const dateSchema = z.iso.date();
/** Time of day, 24h. */
export const timeHHmmSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected HH:mm');

export const roleSchema = z.enum(['staff', 'admin']);
export type Role = z.infer<typeof roleSchema>;

export const frequencySchema = z.enum(['daily', 'weekly']);
export type Frequency = z.infer<typeof frequencySchema>;

export const occurrenceStatusSchema = z.enum(['due', 'done', 'overdue', 'missed']);
export type OccurrenceStatus = z.infer<typeof occurrenceStatusSchema>;

/** `?page=&pageSize=` with the API caps (pageSize ≤ 100). */
export const paginationQueryShape = {
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
};

export function paginatedSchema<T extends z.ZodType>(item: T) {
  return z.object({
    items: z.array(item),
    page: z.number().int().min(1),
    pageSize: z.number().int().min(1).max(100),
    total: z.number().int().min(0),
  });
}

export const errorDetailSchema = z.object({ path: z.string(), message: z.string() });

/** The error body (spec `{ statusCode, error, message }` plus the approved `code` and `details`). */
export const errorResponseSchema = z.object({
  statusCode: z.number().int(),
  error: z.string(),
  message: z.string(),
  code: z.enum(ERROR_CODES).optional(),
  details: z.array(errorDetailSchema).optional(),
});
export type ErrorResponse = z.infer<typeof errorResponseSchema>;

export const idParamsSchema = z.strictObject({ id: uuidSchema });

export const personRefSchema = z.object({ id: uuidSchema, name: z.string() });
export const roomRefSchema = z.object({ id: uuidSchema, name: z.string(), floor: z.number().int() });
