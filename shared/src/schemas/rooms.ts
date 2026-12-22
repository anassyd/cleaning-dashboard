import { z } from 'zod';
import {
  dateSchema,
  datetimeSchema,
  frequencySchema,
  occurrenceStatusSchema,
  paginationQueryShape,
  personRefSchema,
  roomRefSchema,
  timeHHmmSchema,
  uuidSchema,
} from './common.js';

export const QR_PAYLOAD_PREFIX = 'cpm:v1:';

export const roomSchema = z.object({
  id: uuidSchema,
  name: z.string(),
  floor: z.number().int(),
  isActive: z.boolean(),
  createdAt: datetimeSchema,
  updatedAt: datetimeSchema,
});
export type Room = z.infer<typeof roomSchema>;

/** Display label set by admins (D-44). It changes no business rule (scheduling, overdue, scans). */
export const roomPrioritySchema = z.enum(['high', 'medium', 'low']);
export type RoomPriority = z.infer<typeof roomPrioritySchema>;

/** A short-lived signed URL of the room photo (private bucket, D-44), or null when there is none. */
export const roomPhotoUrlSchema = z.url().nullable();

/** Admin view: includes the token and the printable payload (D-20: never sent to staff). */
export const roomAdminSchema = roomSchema.extend({
  qrToken: z.string(),
  qrPayload: z.string(),
  schedulesCount: z.number().int().min(0),
  priority: roomPrioritySchema,
  photoUrl: roomPhotoUrlSchema,
});
export type RoomAdmin = z.infer<typeof roomAdminSchema>;

// ---------- Schedules ----------

/** One rule for every place that builds a schedule (API, dashboard forms). */
export function scheduleShapeIssues(input: {
  frequency: 'daily' | 'weekly';
  daysOfWeek?: readonly number[] | null | undefined;
  windowStart: string;
  windowEnd: string;
}): { path: string; message: string }[] {
  const issues: { path: string; message: string }[] = [];
  if (input.windowEnd <= input.windowStart) {
    issues.push({ path: 'windowEnd', message: 'windowEnd must be after windowStart (overnight windows are not supported)' });
  }
  if (input.frequency === 'weekly') {
    const days = input.daysOfWeek ?? [];
    if (days.length === 0) {
      issues.push({ path: 'daysOfWeek', message: 'daysOfWeek is required for a weekly schedule' });
    } else if (new Set(days).size !== days.length) {
      issues.push({ path: 'daysOfWeek', message: 'daysOfWeek must not repeat a day' });
    }
  } else if (input.daysOfWeek !== null && input.daysOfWeek !== undefined) {
    issues.push({ path: 'daysOfWeek', message: 'daysOfWeek must be empty for a daily schedule' });
  }
  return issues;
}

const daysOfWeekSchema = z.array(z.number().int().min(1).max(7)).min(1).max(7);

export const scheduleSchema = z.object({
  id: uuidSchema,
  roomId: uuidSchema,
  assignedTo: personRefSchema,
  frequency: frequencySchema,
  daysOfWeek: z.array(z.number().int()).nullable(),
  windowStart: timeHHmmSchema,
  windowEnd: timeHHmmSchema,
  isActive: z.boolean(),
  createdAt: datetimeSchema,
  updatedAt: datetimeSchema,
});
export type Schedule = z.infer<typeof scheduleSchema>;

export const roomDetailSchema = roomAdminSchema.extend({ schedules: z.array(scheduleSchema) });

export const createScheduleBodySchema = z
  .strictObject({
    assignedTo: uuidSchema,
    frequency: frequencySchema,
    daysOfWeek: daysOfWeekSchema.nullable().optional(),
    windowStart: timeHHmmSchema,
    windowEnd: timeHHmmSchema,
  })
  .superRefine((value, ctx) => {
    for (const issue of scheduleShapeIssues(value)) {
      ctx.addIssue({ code: 'custom', path: [issue.path], message: issue.message });
    }
  });
export type CreateScheduleBody = z.infer<typeof createScheduleBodySchema>;

/** The combined shape is checked after merging with the stored schedule (service). */
export const updateScheduleBodySchema = z
  .strictObject({
    assignedTo: uuidSchema.optional(),
    frequency: frequencySchema.optional(),
    daysOfWeek: daysOfWeekSchema.nullable().optional(),
    windowStart: timeHHmmSchema.optional(),
    windowEnd: timeHHmmSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'At least one field is required' });
export type UpdateScheduleBody = z.infer<typeof updateScheduleBodySchema>;

// ---------- Rooms: requests ----------

export const roomNameSchema = z.string().trim().min(1).max(100);
export const floorSchema = z.number().int().min(-5).max(200);

export const createRoomBodySchema = z.strictObject({
  name: roomNameSchema,
  floor: floorSchema,
  isActive: z.boolean().default(true),
  priority: roomPrioritySchema.default('medium'),
});
export type CreateRoomBody = z.infer<typeof createRoomBodySchema>;

export const updateRoomBodySchema = z
  .strictObject({
    name: roomNameSchema.optional(),
    floor: floorSchema.optional(),
    isActive: z.boolean().optional(),
    priority: roomPrioritySchema.optional(),
    regenerateQr: z.literal(true).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'At least one field is required' });
export type UpdateRoomBody = z.infer<typeof updateRoomBodySchema>;

export const listRoomsQuerySchema = z.strictObject({
  ...paginationQueryShape,
  search: z.string().trim().min(1).max(100).optional(),
  floor: z.coerce.number().int().min(-5).max(200).optional(),
  includeInactive: z.stringbool().default(false),
});

// ---------- Staff: GET /rooms/my ----------

export const checklistTemplateItemSchema = z.object({ key: z.string(), label: z.string() });

export const myRoomsQuerySchema = z.strictObject({
  date: dateSchema.optional(),
  floor: z.coerce.number().int().min(-5).max(200).optional(),
  status: occurrenceStatusSchema.optional(),
  search: z.string().trim().min(1).max(100).optional(),
});

export const myRoomItemSchema = z.object({
  scheduleId: uuidSchema,
  /**
   * D-44: the API always sends `priority` and `photoUrl`. They are optional in the TYPE only, so a
   * rooms list cached by a client before D-44 still parses.
   */
  room: roomRefSchema.extend({
    priority: roomPrioritySchema.optional(),
    photoUrl: roomPhotoUrlSchema.optional(),
  }),
  windowStart: timeHHmmSchema,
  windowEnd: timeHHmmSchema,
  status: occurrenceStatusSchema,
  /** Q-35 (approved): `{ id, scannedAt }`. */
  completedScan: z.object({ id: uuidSchema, scannedAt: datetimeSchema }).nullable(),
  /** SHA-256 of the token, for offline recognition (D-20). */
  qrTokenHash: z.string().regex(/^[0-9a-f]{64}$/),
  /**
   * D-51: this room's EFFECTIVE checklist (its own template, else the global one) and the template
   * version to send back with a scan of this room. Optional in the TYPE only, so a rooms list cached
   * before D-51 still parses; clients then fall back to the top-level template.
   */
  checklistVersion: z.number().int().min(1).optional(),
  checklistTemplate: z.array(checklistTemplateItemSchema).optional(),
});

export const myRoomsResponseSchema = z.object({
  date: dateSchema,
  timezone: z.string(),
  /** The current template version. The client sends it back with each scan (D-37). */
  checklistVersion: z.number().int().min(1),
  checklistTemplate: z.array(checklistTemplateItemSchema),
  items: z.array(myRoomItemSchema),
});
export type MyRoomsResponse = z.infer<typeof myRoomsResponseSchema>;

// ---------- Admin: per-room checklist (D-51) ----------

export const ROOM_CHECKLIST_MAX_ITEMS = 20;
export const checklistLabelSchema = z.string().trim().min(1).max(100);

/** GET/PUT /rooms/:id/checklist. `version` counts per room (or among global templates when not custom). */
export const roomChecklistSchema = z.object({
  items: z.array(checklistTemplateItemSchema),
  version: z.number().int().min(0),
  /** The template's unique id, the value scans reference in `checklistVersion`. */
  templateVersion: z.number().int().min(1).nullable(),
  isCustom: z.boolean(),
});
export type RoomChecklist = z.infer<typeof roomChecklistSchema>;

/** Publishes a new version. An empty list resets the room to the global template. */
export const updateRoomChecklistBodySchema = z.strictObject({
  items: z.array(z.strictObject({ label: checklistLabelSchema })).max(ROOM_CHECKLIST_MAX_ITEMS),
});
export type UpdateRoomChecklistBody = z.infer<typeof updateRoomChecklistBodySchema>;

// Staff directory and management schemas live in ./staff.ts (D-50).
