# Backend — Fastify API and Supabase database

The REST API (Fastify + TypeScript + Zod) and the Supabase database layer (migrations, RLS, SQL functions, seed, pgTAP tests).

- Every request runs with the **caller's JWT**, so Row Level Security applies to every query. The service-role key is optional and used only for the Auth admin API (create staff, ban/unban on deactivate), never for data (D-50).
- Writes with invariants (scan + audit entry, idempotency, QR rotation, schedule replacement) happen inside Postgres functions, in one transaction.
- Errors always look like `{ statusCode, error, message, code?, details? }`.

## Prerequisites
- Node.js 22.12 or newer
- Docker running (the local Supabase stack runs in containers)

## Setup (local stack only)
```bash
npm install                 # from the repository root (npm workspaces: shared, backend)
npm run db:start -w backend # first run downloads the images and can take several minutes
npm run db:reset -w backend # applies every migration, then supabase/seed.sql
cp backend/.env.example backend/.env
```
Fill `backend/.env` from `npx supabase status` (run inside `backend/`): `SUPABASE_URL` = `API_URL`, `SUPABASE_ANON_KEY` = `ANON_KEY`. Never commit `.env`.

## Run
```bash
npm run dev -w backend      # watch mode (tsx), http://localhost:3000
npm run build -w backend    # compiles shared/ and backend/ to dist/
npm run start -w backend    # runs the compiled server (node dist/server.js)
curl http://localhost:3000/health   # {"status":"ok","db":"ok"}
```

## Routes
| Area | Routes |
|---|---|
| Auth (public, rate-limited) | `POST /auth/register` · `POST /auth/login` · `POST /auth/forgot-password` · `POST /auth/refresh` |
| Auth (signed in) | `GET /auth/me` · `POST /auth/logout` |
| Staff | `GET /rooms/my` · `POST /scans` · `POST /scans/sync` · `POST /scans/:id/photo` · `GET /scans/my` |
| Admin (staff management, D-50) | `GET /staff` · `POST /staff` · `PATCH /staff/:id` (the last two need `SUPABASE_SERVICE_ROLE_KEY` = `SERVICE_ROLE_KEY` from `npx supabase status`, else 503) |
| Admin | `GET /rooms` · `GET /rooms/:id` · `POST /rooms` · `PATCH /rooms/:id` · `POST /rooms/:id/schedules` · `PATCH /schedules/:id` · `GET /scans` · `GET /reports/overdue` · `GET /reports/proof` · `GET /reports/summary` · `GET /audit` · `GET /audit/verify` |
| Public | `GET /health` |

The full contract is in `docs/architecture/API_SPECIFICATION.md`. The shared Zod schemas are in `shared/src/schemas/`.

## Demo accounts (local seed only)
| Role | Email | Password |
|---|---|---|
| admin | admin@cleaningplan.test | Admin-Demo-2026 |
| staff | staff@cleaningplan.test | Staff-Demo-2026 |
| staff | staff2@cleaningplan.test, staff3@cleaningplan.test, staff4@cleaningplan.test | Staff-Demo-2026 |

> **Local demo credentials only.** These passwords exist only so the demo works on the local Supabase stack (D-29).
> - They are public and are **not secrets**.
> - They must **never** be used in production or on any hosted Supabase project.
> - `supabase/seed.sql` must never be run against a hosted database.
> - The tests refuse to run unless the Supabase URL is `127.0.0.1` or `localhost`.

## Quality gates
| Command | What it checks |
|---|---|
| `npm run typecheck -w backend` | TypeScript strict (backend and shared) |
| `npm run lint -w backend` | ESLint with `typescript-eslint` strict, type-checked rules |
| `npm test -w backend` | Vitest: 46 unit tests (no database) and 72 integration tests (`app.inject` against the local stack, plus an unresponsive upstream for the outage cases) |
| `npm run db:test -w backend` | pgTAP: 185 tests on RLS, grants, every SQL function, checklist versions, the audit chain and tamper detection |
| `npm run test:db-integration -w backend` | 13 HTTP tests: 20-way concurrency and Storage permissions |
| `npm run build -w backend` | Compiles to `dist/` |
| `npm audit --omit=dev` | Production dependencies |

The integration tests need the local stack running and seeded. They add rooms, scans and photos to the local database. `npm run db:reset -w backend` returns it to the seed state. Results are recorded in `docs/architecture/TESTING_STRATEGY.md` §9–§10.

## What the database enforces
- Row Level Security on every public table. `anon` has no grants.
- Scans and audit entries are written only by SECURITY DEFINER functions.
- The audit log is an append-only hash chain. It is **tamper-evident, not tamper-proof**: a database owner can defeat it (see `docs/architecture/AUDIT_LOG_DESIGN.md` §7).
- The `app_role` claim comes from the Custom Access Token Hook. The reserved `role` claim is never used for authorization.

## Safety
- `supabase link` and `supabase db push` are not used. They need explicit approval.
- Migrations that have been shared must not be edited. Add a new migration instead.
- `npm run db:types -w backend` regenerates `src/lib/database.types.ts` after a schema change.
