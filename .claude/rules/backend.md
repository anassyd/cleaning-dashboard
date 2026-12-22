---
paths:
  - "backend/src/**"
  - "backend/test/**"
  - "backend/scripts/**"
---
# Backend Rules (Fastify + Supabase)

## Structure
- `src/app.ts` exports `buildApp(opts)`, which returns a configured Fastify instance (used by `server.ts` **and** the tests). `src/server.ts` only listens.
- `src/config/env.ts` holds the Zod-validated env. Import config from there and never read `process.env` elsewhere.
- `src/plugins/` holds cross-cutting `fastify-plugin` plugins: `supabase`, `auth` (JWT + `app_role`), `errors`, `security` (helmet, cors, rate-limit).
- `src/modules/<feature>/` holds `<feature>.routes.ts` (route definitions + Zod schemas), `<feature>.service.ts` (Supabase calls and logic), and `<feature>.schemas.ts` when not in `shared/`.
- `src/lib/` holds pure helpers (time, csv, errors).

## Routes
- Every route declares Zod schemas for `params`, `querystring`, `body` **and** `response` (Zod type provider). Bodies are `.strict()`.
- Auth via `preHandler: [app.authenticate, app.requireRole('admin')]`. Every route is authenticated unless explicitly public (auth routes and health only).
- Handlers stay thin: parse, call the service, map the result. No SQL in handlers.
- Paths are exactly as in `docs/architecture/API_SPECIFICATION.md` (no prefix).

## Data access
- Per request: `request.supabase` = a Supabase client created with the **caller's JWT**, so RLS applies.
- `app.supabaseAdmin` (service role) is used **only** for Auth admin operations and the seed. Every use needs a comment explaining why the user client can't do it.
- Writes with invariants call Postgres functions through `.rpc()`. Never re-implement idempotency or audit logic in Node.
- Map Postgres function errors (`P0001` + code message) and PostgREST errors to API error codes in one place (`lib/errors.ts`).

## Errors
- Throw `AppError(statusCode, code, message, details?)`. The global `setErrorHandler` renders `{ statusCode, error, message, code?, details? }`.
- Zod validation errors → 400 `VALIDATION_FAILED` with `details: [{ path, message }]`.
- Unknown errors → 500 with a generic message. Log the full error server-side.

## Security
- Register `@fastify/helmet`, `@fastify/cors` (allow-list from env), `@fastify/rate-limit` (stricter limits on auth routes), and body limits.
- pino `redact` covers `req.headers.authorization`, `*.password`, `*.accessToken`, `*.refreshToken`, `*.qrToken`.

## Quality gates
`npm run typecheck -w backend` · `npm run lint -w backend` · `npm test -w backend` · `npm run db:test -w backend` · `npm run build -w backend`
