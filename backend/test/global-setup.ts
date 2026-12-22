import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/**
 * Runs once before all test files. Reads the LOCAL Supabase stack's URL and anon key from
 * `supabase status` (never from a file) and signs the seeded accounts in once, so the test files
 * don't hit Supabase Auth's own sign-in rate limit. Unit tests don't need the stack: if it isn't
 * running, `stack` is null and only the integration tests fail, with a clear message.
 */

export interface SeedUser {
  id: string;
  token: string;
  refreshToken: string;
}

export interface StackContext {
  url: string;
  anonKey: string;
  /** Local stack only: lets the staff-management tests build an app with the Auth-admin client (D-50). */
  serviceRoleKey: string | null;
  admin: SeedUser;
  staff1: SeedUser;
  staff2: SeedUser;
}

declare module 'vitest' {
  export interface ProvidedContext {
    stack: StackContext | null;
    stackError: string | null;
  }
}

const backendDir = fileURLToPath(new URL('..', import.meta.url));

function readStatus(): { url: string; anonKey: string; serviceRoleKey: string | null } {
  const out = execSync('npx supabase status -o env', { cwd: backendDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const env: Record<string, string> = {};
  for (const line of out.split(/\r?\n/)) {
    const match = /^([A-Z0-9_]+)="?(.*?)"?$/.exec(line.trim());
    if (match?.[1] && match[2] !== undefined) env[match[1]] = match[2];
  }
  const url = env.API_URL;
  const anonKey = env.ANON_KEY;
  if (!url || !anonKey) throw new Error('supabase status returned no API_URL / ANON_KEY');
  if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(url)) {
    throw new Error(`Refusing to test against a non-local Supabase URL: ${url}`);
  }
  return { url, anonKey, serviceRoleKey: env.SERVICE_ROLE_KEY ?? null };
}

async function signIn(url: string, anonKey: string, email: string, password: string): Promise<SeedUser> {
  const response = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: anonKey, 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const body = (await response.json()) as { access_token?: string; refresh_token?: string; user?: { id: string } };
  if (!response.ok || !body.access_token || !body.refresh_token || !body.user) {
    throw new Error(`Seed sign-in failed for ${email} (${response.status}). Run \`npm run db:reset\`.`);
  }
  return { id: body.user.id, token: body.access_token, refreshToken: body.refresh_token };
}

interface ProvideApi {
  provide: <K extends 'stack' | 'stackError'>(key: K, value: K extends 'stack' ? StackContext | null : string | null) => void;
}

export default async function setup(project: ProvideApi): Promise<void> {
  try {
    const { url, anonKey, serviceRoleKey } = readStatus();
    const [admin, staff1, staff2] = await Promise.all([
      signIn(url, anonKey, 'admin@cleaningplan.test', 'Admin-Demo-2026'),
      signIn(url, anonKey, 'staff@cleaningplan.test', 'Staff-Demo-2026'),
      signIn(url, anonKey, 'staff2@cleaningplan.test', 'Staff-Demo-2026'),
    ]);
    project.provide('stack', { url, anonKey, serviceRoleKey, admin, staff1, staff2 });
    project.provide('stackError', null);
  } catch (error: unknown) {
    project.provide('stack', null);
    project.provide('stackError', error instanceof Error ? error.message : String(error));
  }
}
