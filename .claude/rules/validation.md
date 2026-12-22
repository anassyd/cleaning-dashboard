# Validation Rules

## Backend (Zod — spec: "Zod validation on every route")
- Every route declares Zod schemas for params, querystring, body and response. Objects are `.strict()` (unknown keys → 400).
- Strings have min/max lengths. Numbers have bounds. Arrays have `.max()` (checklist ≤ 20, sync ≤ 100). IDs use `z.string().uuid()`. Timestamps use `z.string().datetime({ offset: true })`. Times of day are `HH:mm` regexes.
- Query numbers use `z.coerce.number().int()` with bounds. Pagination: `page ≥ 1`, `1 ≤ pageSize ≤ 100`.
- Server-controlled fields (`userId`, `role`, `syncedAt`, `qrToken` on create, `id` on create) are never accepted.
- Env vars are validated with Zod at startup, and the process exits on an invalid config.
- Business validation (assignment, token validity, time range) lives in SQL functions and maps to 403/409/422.

## Database
- CHECK constraints mirror the critical invariants, so bad data can't enter even if the API is bypassed.

## Clients (mobile, dashboard)
- Use the **same Zod schemas from `shared/`** for forms. Client validation is for UX only, so always handle a server 400 and map `details[].path` to fields.
- Parse API responses with the shared schemas at the client boundary in dev and tests at least.
- Validate scanned QR payloads (`cpm:v1:<token>`) before using them.
