import { z } from 'zod';

/**
 * The only place that reads configuration. Validated at startup: an invalid config stops the
 * process (rules/validation.md). No secret has a default.
 */
const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    HOST: z.string().min(1).default('0.0.0.0'),
    PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

    SUPABASE_URL: z.url(),
    SUPABASE_ANON_KEY: z.string().min(20),
    SUPABASE_JWT_ISSUER: z.url().optional(),
    /** Legacy HS256 projects only. Projects with asymmetric keys are verified through JWKS. */
    SUPABASE_JWT_SECRET: z.string().min(32).optional(),
    /**
     * Optional (D-50). Used ONLY by lib/auth-admin.ts to create and ban/unban staff Auth users.
     * Never used for data queries. When missing, POST /staff and PATCH /staff/:id answer 503.
     */
    SUPABASE_SERVICE_ROLE_KEY: z.string().min(20).optional(),

    CORS_ORIGINS: z
      .string()
      .default('')
      .transform((value) =>
        value
          .split(',')
          .map((origin) => origin.trim())
          .filter((origin) => origin.length > 0),
      )
      .pipe(z.array(z.url())),
    PASSWORD_RESET_REDIRECT_URL: z.url().optional(),
    SIGNED_URL_TTL_SECONDS: z.coerce.number().int().min(30).max(86_400).default(300),
    /** Time limit for every call to Supabase (database, Auth, Storage), in ms. Past it: 503 (D-38). */
    DB_TIMEOUT_MS: z.coerce.number().int().min(200).max(60_000).default(5000),
    TRUST_PROXY: z.stringbool().default(false),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production' && !env.SUPABASE_URL.startsWith('https://')) {
      ctx.addIssue({ code: 'custom', path: ['SUPABASE_URL'], message: 'must use https in production' });
    }
  });

export type Env = z.infer<typeof envSchema>;

/** Parses and validates the environment. Throws a readable error listing every bad variable. */
export function loadEnv(source: Readonly<Record<string, string | undefined>>): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  return parsed.data;
}
