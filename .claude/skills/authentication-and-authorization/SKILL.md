---
name: authentication-and-authorization
description: Implement and review auth for the Cleaning Plan Manager using Supabase Auth (not custom token logic) — backend proxy routes (register/login/forgot/refresh/logout/me), Fastify JWT verification via JWKS or legacy secret, the app_role custom claim from a Custom Access Token Hook, requireRole guards, request-scoped Supabase client so RLS applies, Expo SecureStore session handling with silent refresh and queue-preserving auto-logout, and the admin-only dashboard guard. Use for any login, session, role or permission work.
---

# Authentication & Authorization (Supabase Auth + Fastify)

Rules: `.claude/rules/auth.md`. References: https://supabase.com/docs/guides/auth · https://supabase.com/docs/guides/auth/sessions · https://supabase.com/docs/guides/auth/jwts · https://supabase.com/docs/guides/auth/auth-hooks/custom-access-token-hook · https://docs.expo.dev/versions/latest/sdk/securestore/
The spec defines exactly two roles: `staff` and `admin`. Never add roles.

## What Supabase owns (do NOT re-implement)
- Password hashing and storage, email delivery for resets.
- Access-token issuing, **refresh-token rotation and reuse detection**, session revocation.
- So there's no custom refresh-token table, no hashing of refresh tokens in our DB, and no home-made JWT signing.

## Backend routes (spec + approved additions)
| Route | Implementation |
|---|---|
| `POST /auth/register` | `supabase.auth.signUp({ email, password, options: { data: { name } } })`. The `handle_new_user` trigger creates `profiles(role='staff')`. The client can never set the role |
| `POST /auth/login` | `supabase.auth.signInWithPassword` → `{ accessToken, refreshToken, expiresAt, user }` |
| `POST /auth/forgot-password` | `supabase.auth.resetPasswordForEmail(email, { redirectTo })` → always 202 |
| `POST /auth/refresh` | `supabase.auth.refreshSession({ refresh_token })`. Supabase rotates the token |
| `POST /auth/logout` | revoke the session through the Supabase Auth admin API (check the exact method and scope in the supabase-js docs for the installed version) |
| `GET /auth/me` | the profile (RLS: own row) + email |
Use a fresh, non-persisting Supabase client per call for these (`auth: { persistSession: false, autoRefreshToken: false }`), so one user's session never leaks into another request.

## Token verification (Fastify `auth` plugin)
```ts
// asymmetric signing keys (newer projects / local CLI may differ — check `supabase status` / docs)
const jwks = createRemoteJWKSet(new URL(`${SUPABASE_URL}/auth/v1/.well-known/jwks.json`));
const { payload } = await jwtVerify(token, jwks, { issuer: `${SUPABASE_URL}/auth/v1`, audience: 'authenticated' });
// legacy HS256 projects: jwtVerify(token, new TextEncoder().encode(SUPABASE_JWT_SECRET), {...})
request.user = { id: payload.sub, email: payload.email, role: payload.app_role };   // custom claim
```
- A missing or unknown `app_role` → 403. An invalid or expired token → 401 `AUTH_TOKEN_INVALID`.
- `app.requireRole('admin' | 'staff')` is a preHandler factory.
- `request.supabase` = `createClient(URL, ANON_KEY, { global: { headers: { Authorization: \`Bearer ${token}\` } }, auth: { persistSession: false } })`, so **RLS applies as the caller**.

## Role claim
The Custom Access Token Hook (`public.custom_access_token_hook`) adds `app_role` from `profiles.role` (SQL in the `supabase-database-design` skill). The reserved `role` claim stays `authenticated`. Role changes apply at the next token refresh.

## Authorization layers (deny by default)
1. Fastify guards on every non-public route. The public ones are `/auth/register`, `/auth/login`, `/auth/forgot-password`, `/auth/refresh` and `/health`.
2. RLS on every table, evaluated with the caller's JWT.
3. SECURITY DEFINER functions re-check `auth.uid()` and `app_role`.
4. Ownership is enforced in SQL (`user_id = auth.uid()`), never trusted from the request body. A resource the caller can't see → 404.

## Mobile session (Expo)
- SecureStore keys: `cpm.access_token`, `cpm.refresh_token`, `cpm.expires_at` (separate small values).
- **Silent refresh** (approved decision): refresh shortly before `expires_at` and on a 401 (single-flight). **Auto-logout only when the refresh fails.**
- Logout clears SecureStore, the session store and the query cache, and **keeps the offline scan queue** (rows are tagged with `user_id`, and they sync after the same user logs in again).
- An admin logging into the mobile app → "Use the web dashboard" + sign out (the mobile app is staff-only).

## Dashboard
- `supabase.auth.signInWithPassword` with the anon key. If the `app_role` isn't `admin` → `signOut()` + an error toast.
- The API is called with `session.access_token`. A 401 → `refreshSession()` once → otherwise redirect to `/login`.

## Hardening checklist
- [ ] Register can't produce admins (strict Zod body + the trigger forces `staff`).
- [ ] Generic login and forgot messages. Rate limits on register, login, forgot and refresh.
- [ ] The password policy (8–72, a letter + a digit) is enforced in Zod. Supabase's minimum length is configured as well.
- [ ] The service-role key exists only in `backend/.env` and is never logged or returned.
- [ ] Every protected route is tested for 401 and 403. Every staff route is tested for cross-user denial.
- [ ] Tokens never appear in logs (pino redaction) or in mobile AsyncStorage.

## Required tests
401 with no token / expired token / tampered token · 403 when `app_role` is missing or wrong · a staff call to an admin route → 403 · register with `role` in the body → 400 · forgot-password for an unknown email → 202 · refresh → a new session, the old refresh token rejected · logout → the refresh fails afterwards.
