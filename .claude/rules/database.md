---
paths:
  - "backend/supabase/**"
  - "backend/scripts/seed.ts"
---
# Database Rules (Supabase PostgreSQL, no ORM)

## Migrations
- They live in `backend/supabase/migrations/<timestamp>_<snake_case>.sql`, created with `npx supabase migration new <name>`.
- Apply locally with `npx supabase db reset` (the local stack only). Never `supabase db push` or `supabase link` to a hosted project without approval.
- Never edit a migration that has been shared or pushed. Add a new one. (Before the first shared commit, migrations may be refined.)
- Each migration is idempotent where practical (`create ... if not exists`, `create or replace function`).

## Schema
- Tables are snake_case plurals in `public`. Every table has `id`. Mutable tables have `created_at` and `updated_at` (with an `updated_at` trigger).
- Keep the spec's column names exactly (`qr_token`, `window_start`, `photo_url`, `prev_hash`, …). Mark extensions in `DATABASE_DESIGN.md`.
- `timestamptz` for instants, `time` for windows, UTC storage. Facility timezone via `public.app_timezone()`.
- Make `on delete` explicit on every FK. Index every FK and every filter or sort column used by an endpoint.
- Put invariants in CHECK constraints (window order, frequency/days, lengths).

## Security
- `alter table ... enable row level security` on **every** public table, in the same migration that creates it.
- Policies use `(select auth.uid())` and `(select public.is_admin())`, the Supabase-recommended form.
- No policy grants anything to `anon`.
- SECURITY DEFINER functions: `set search_path = ''`, fully-qualified names, an explicit caller/role check at the top, `revoke execute ... from public, anon`, then grant to `authenticated` only where intended.
- `audit_log`: no write grants for `anon`/`authenticated`/`service_role`, plus mutation-blocking triggers.

## Functions & transactions
- Multi-statement business writes (scan + audit) happen inside one function, which is one transaction.
- Raise domain errors as `raise exception using errcode = 'P0001', message = '<CODE>', detail = '<human text>'` so the backend can map them.
- Pass explicit "now" parameters (with `now()` as the default) to time-dependent functions, so tests are deterministic.

## Tests
- pgTAP in `backend/supabase/tests/*.test.sql`, run with `npx supabase test db`. Every function and policy has tests, including denial cases for `anon` and the wrong role.
