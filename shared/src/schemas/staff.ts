import { z } from 'zod';
import { emailSchema, passwordSchema } from './auth.js';
import { uuidSchema } from './common.js';

// ---------- Staff directory and management (admin, D-50) ----------

export const staffQuerySchema = z.strictObject({
  search: z.string().trim().min(1).max(100).optional(),
  /** Include deactivated staff. Default: active staff only. */
  includeInactive: z.stringbool().default(false),
});
export type StaffQuery = z.infer<typeof staffQuerySchema>;

export const staffItemSchema = z.object({
  id: uuidSchema,
  name: z.string(),
  email: z.string(),
  isActive: z.boolean(),
});
export type StaffItem = z.infer<typeof staffItemSchema>;

export const staffResponseSchema = z.object({ items: z.array(staffItemSchema) });
export type StaffResponse = z.infer<typeof staffResponseSchema>;

/** POST /staff: the new member always gets role staff (handle_new_user trigger). */
export const createStaffBodySchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
  email: emailSchema,
  password: passwordSchema,
});
export type CreateStaffBody = z.infer<typeof createStaffBodySchema>;

/** PATCH /staff/:id: rename and/or deactivate / reactivate. At least one field. */
export const updateStaffBodySchema = z
  .strictObject({
    name: z.string().trim().min(1).max(100).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((body) => body.name !== undefined || body.isActive !== undefined, { message: 'Send name or isActive' });
export type UpdateStaffBody = z.infer<typeof updateStaffBodySchema>;
