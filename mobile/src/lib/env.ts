import { z } from 'zod';

/**
 * Public configuration. EXPO_PUBLIC_* values are embedded in the bundle: never secrets.
 * Read statically (process.env.EXPO_PUBLIC_API_URL) so Expo can inline it.
 */
const schema = z.object({ apiUrl: z.url() }).refine((value) => __DEV__ || value.apiUrl.startsWith('https://'), {
  message: 'EXPO_PUBLIC_API_URL must use https outside development (rules/security.md)',
});

export interface AppEnv {
  apiUrl: string;
}

export function readEnv(): AppEnv {
  const parsed = schema.safeParse({ apiUrl: process.env.EXPO_PUBLIC_API_URL });
  if (!parsed.success) {
    throw new Error(
      `App configuration is invalid: ${parsed.error.issues.map((issue) => issue.message).join('; ')}. Check EXPO_PUBLIC_API_URL in mobile/.env.`,
    );
  }
  return { apiUrl: parsed.data.apiUrl };
}
