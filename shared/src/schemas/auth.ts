import { z } from 'zod';
import { datetimeSchema, roleSchema, uuidSchema } from './common.js';

/** Password policy (D-09): 8–72 characters, at least one letter and one digit. */
export const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(72, 'Password must be at most 72 characters')
  .regex(/[A-Za-z]/, 'Password must contain a letter')
  .regex(/\d/, 'Password must contain a digit');

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));

export const registerBodySchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
  email: emailSchema,
  password: passwordSchema,
});
export type RegisterBody = z.infer<typeof registerBodySchema>;

export const loginBodySchema = z.strictObject({
  email: emailSchema,
  // Login doesn't re-apply the policy: a weak legacy password must still fail as "invalid credentials".
  password: z.string().min(1).max(72),
});
export type LoginBody = z.infer<typeof loginBodySchema>;

export const forgotPasswordBodySchema = z.strictObject({ email: emailSchema });

export const refreshBodySchema = z.strictObject({ refreshToken: z.string().min(1).max(2048) });

export const profileSchema = z.object({
  id: uuidSchema,
  email: z.string(),
  name: z.string(),
  role: roleSchema,
  createdAt: datetimeSchema,
});
export type Profile = z.infer<typeof profileSchema>;

export const sessionSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  expiresAt: z.number().int(),
  tokenType: z.literal('bearer'),
  user: z.object({ id: uuidSchema, email: z.string(), name: z.string(), role: roleSchema }),
});
export type Session = z.infer<typeof sessionSchema>;

export const registerResponseSchema = z.object({
  user: profileSchema,
  session: sessionSchema.nullable(),
  emailConfirmationRequired: z.boolean(),
});

export const messageResponseSchema = z.object({ message: z.string() });
