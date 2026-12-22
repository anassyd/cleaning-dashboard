---
name: database-migrations
description: Create, apply, test and review Supabase CLI SQL migrations for the local stack — migration new, db reset, test db (pgTAP), diff, migration list — plus safe-change rules (no editing shared migrations, expand/contract for breaking changes) and approval boundaries for hosted projects. Use whenever the database schema, functions or policies change.
---

# Database Migrations (Supabase CLI)

Reference: https://supabase.com/docs/reference/cli/introduction and https://supabase.com/docs/guides/local-development. The CLI is a dev dependency of `backend/` (`npx supabase …`, run inside `backend/`). Check `npx supabase --version` and `--help` for exact flags.

## Commands (run in backend/)
| Purpose | Command | Safe? |
|---|---|---|
| Start/stop the local stack (Docker) | `npx supabase start` / `npx supabase stop` | ✅ |
| Local URLs and keys | `npx supabase status` | ✅ (prints local dev keys, not secrets) |
| New migration file | `npx supabase migration new <snake_case>` | ✅ |
| Rebuild the local DB from migrations (+ `seed.sql`) | `npx supabase db reset` | ✅ local only |
| Run pgTAP tests | `npx supabase test db` | ✅ |
| Diff the local DB against migrations | `npx supabase db diff` | ✅ |
| List migrations | `npx supabase migration list` | ✅ (local) |
| Link to a hosted project | `npx supabase link` | ⚠ approval |
| Push migrations to hosted | `npx supabase db push` | ⚠ approval |
| `db reset --linked` (hosted) | — | ⛔ never without explicit approval |

## Workflow
1. `npx supabase migration new <change>`, then write the SQL (tables + RLS + grants in the same file).
2. `npx supabase db reset` and read the output. Fix any error.
3. Write or extend `supabase/tests/<area>.test.sql`, then `npx supabase test db`.
4. Update `docs/architecture/DATABASE_DESIGN.md`.

## Rules
- Before the first commit that's pushed or shared, migrations can be refined in place. After that, **never edit a shared migration**: add a new one.
- Order matters. Name files by intent (`…_core_schema.sql`, `…_rls.sql`, `…_functions.sql`).
- Breaking changes on shared data use expand, then backfill, then contract.
- The audit chain must remain valid. Never write migrations that update or delete `audit_log` rows.

## Checklist
- [ ] `db reset` runs clean from zero.
- [ ] `test db` is all green.
- [ ] RLS is enabled for new tables. Grants are reviewed.
- [ ] No hosted-project commands were run without approval.
