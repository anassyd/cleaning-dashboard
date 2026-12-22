import { z } from 'zod';
import { decodeJwtClaims } from './jwt';

/**
 * The only place that reads `import.meta.env`. Every VITE_* value ships in the bundle, so the
 * anon key is the only key allowed: a service-role / secret key stops the app at startup.
 */
const envSchema = z.object({
  VITE_API_URL: z.url(),
  VITE_SUPABASE_URL: z.url(),
  VITE_SUPABASE_ANON_KEY: z
    .string()
    .min(20)
    .refine((key) => !key.startsWith('sb_secret_'), 'must be the publishable/anon key, never a secret key')
    .refine((key) => decodeJwtClaims(key)?.role !== 'service_role', 'must be the anon key, never the service-role key'),
});

export type DashboardEnv = z.infer<typeof envSchema>;

function loadEnv(): DashboardEnv {
  const parsed = envSchema.safeParse(import.meta.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
    throw new Error(`Invalid dashboard configuration (see dashboard/.env.example): ${issues}`);
  }
  return { ...parsed.data, VITE_API_URL: parsed.data.VITE_API_URL.replace(/\/+$/, '') };
}

export const env = loadEnv();
