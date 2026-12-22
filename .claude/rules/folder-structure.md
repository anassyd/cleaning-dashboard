# Folder Structure Rules

Canonical layout: `CLAUDE.md` §3. The spec requires the sub-projects `/mobile`, `/backend`, `/dashboard`.

## backend/
- `src/app.ts` (buildApp), `src/server.ts` (listen), `src/config/`, `src/plugins/`, `src/modules/<feature>/`, `src/lib/`.
- `test/` holds integration tests (`*.test.ts`) and `test/helpers/` (app factory, users, tokens).
- `scripts/` holds `seed.ts`.
- `supabase/` holds `config.jsonc`, `migrations/`, `tests/` (pgTAP `*.test.sql`), and `seed.sql` only if needed (P1 uses the SQL seed, see D-29; a TS seed with the service role may replace it later).
- A module never imports another module's internals. Shared code goes to `lib/` or `shared/`.

## mobile/
- `src/app/` holds Expo Router routes only (thin screens).
- `src/features/<feature>/` holds `api/`, `components/`, `hooks/`, `store/`, `types.ts`, `__tests__/`.
- `src/components/ui/`, `src/lib/` (api client, secure storage, sqlite queue, sync engine), `src/theme/`.

## dashboard/
- `src/routes/` or `src/pages/` (one folder per page), `src/components/ui/`, `src/features/<feature>/`, `src/lib/` (api client, supabase client), `src/styles/`.

## shared/
- `src/schemas/` (Zod), `src/errors.ts` (error codes), `src/index.ts`. No runtime dependencies besides `zod`. No Node-only or React Native-only APIs.

## docs/
- `Cleaning_Plan_Task.pdf` (spec), `architecture/`, `adr/`, `environment-setup-report.md`.

A new top-level folder needs an ADR.
