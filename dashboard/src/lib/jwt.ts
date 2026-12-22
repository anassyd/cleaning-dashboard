import { z } from 'zod';

const claimsSchema = z.object({ app_role: z.string().optional(), role: z.string().optional() }).loose();
export type JwtClaims = z.infer<typeof claimsSchema>;

/**
 * Reads the payload of a JWT without verifying it. UI decisions only: the API verifies every token,
 * and RLS enforces the role server-side. Returns null for anything that isn't a readable JWT.
 */
export function decodeJwtClaims(token: string): JwtClaims | null {
  const payload = token.split('.')[1];
  if (!payload) return null;
  try {
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(payload.length / 4) * 4, '=');
    const json = new TextDecoder().decode(Uint8Array.from(atob(base64), (char) => char.charCodeAt(0)));
    const parsed = claimsSchema.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : null;
  } catch {
    // Not base64 or not JSON: treat as "no claims".
    return null;
  }
}

/** The custom `app_role` claim (Custom Access Token Hook). Never the reserved `role` claim. */
export function appRoleOf(accessToken: string): string | null {
  return decodeJwtClaims(accessToken)?.app_role ?? null;
}
