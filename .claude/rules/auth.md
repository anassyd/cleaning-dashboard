# Authentication & Authorization Rules

The spec defines exactly two roles: `staff` (cleaning staff) and `admin`. Don't add roles.

## Identity
- Supabase Auth (email + password). The backend proxies `/auth/register`, `/auth/login`, `/auth/forgot-password`, `/auth/refresh`, `/auth/logout` and `/auth/me`. The dashboard signs in with supabase-js directly.
- Registration **always** creates role `staff` (the `handle_new_user` trigger). Admins come only from the seed or SQL.
- Password policy: 8–72 characters, at least one letter and one digit. Email confirmation is disabled for the challenge (documented in the README).
- Login, register, forgot and refresh are rate-limited. Messages are generic (no account enumeration).

## Tokens
- The Fastify `auth` plugin verifies the Supabase access token (JWKS for asymmetric keys, or the JWT secret for legacy HS256): signature, `exp`, `iss`, `aud = authenticated`.
- The role comes from the custom claim **`app_role`** (Custom Access Token Hook). Never overwrite or rely on the reserved `role` claim.
- A missing `app_role` claim means 403.
- Mobile: silent refresh. Auto-logout only when the refresh fails. Tokens only in SecureStore (separate keys). The offline scan queue survives logout.

## Authorization (layered, deny by default)
1. Fastify guards: `authenticate` + `requireRole('admin' | 'staff')` on every non-public route.
2. A per-request Supabase client with the caller's JWT, so RLS applies.
3. RLS policies on every table (`DATABASE_DESIGN.md` §7).
4. SECURITY DEFINER functions re-check `auth.uid()` and the role internally.
- `user_id` / `actor_id` always come from `auth.uid()` inside SQL, never from request bodies.
- A resource that isn't visible to the caller → 404 (no existence leak).
- Every protected route has tests for 401, 403 and cross-user denial.
