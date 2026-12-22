# Error Handling Rules

## General
- Never swallow errors. `catch (error: unknown)`, then narrow.
- Errors carry a stable UPPER_SNAKE `code` (from `shared/src/errors.ts`). Clients branch on `code`, never on `message`.

## Backend (Fastify)
- Use one `app.setErrorHandler`, which renders `{ statusCode, error, message, code?, details? }` (`error` = the HTTP reason phrase).
- Throw `AppError` from services. Map Zod errors → 400 `VALIDATION_FAILED`. Map Postgres function errors (SQLSTATE `P0001`, message = code) through a single table in `lib/errors.ts`: `QR_TOKEN_INVALID` → 422, `ROOM_NOT_ASSIGNED` → 403, `SCAN_ID_CONFLICT` → 409, `SCANNED_AT_OUT_OF_RANGE` → 422, `FORBIDDEN` → 403, and so on.
- PostgREST errors: unique violation `23505` → 409, RLS denial or no rows → 404/403 per the route contract.
- 5xx: a generic message, the full error logged with the request ID. Never return SQL, stack traces or internal paths.
- `setNotFoundHandler` returns the same error shape (404 `NOT_FOUND`).

## Mobile
- The API client converts responses into a typed `ApiError { statusCode, code, message, details }`.
- Sync engine: classify errors as **retryable** (network, timeout, 5xx, 429) or **permanent** (domain 4xx codes). See `OFFLINE_SYNC_DESIGN.md` §4.1.
- 401 → one single-flight refresh, then retry. If the refresh fails → auto-logout (the queue is kept).
- Screens render error states with a retry. There's a root error boundary.

## Dashboard
- Every mutation shows a toast on success and on error (spec). Every query renders an error state with a retry.
- 401 → `supabase.auth.refreshSession()` once, then redirect to `/login`.
