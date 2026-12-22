---
name: testing-and-quality
description: Testing strategy and execution for this repo — pgTAP database tests via supabase test db, Vitest unit + integration tests for the Fastify backend (app.inject against local Supabase), jest-expo + React Native Testing Library for mobile, Vitest + Testing Library for the dashboard, regression tests, and the quality-gate commands. Use when writing tests, verifying a bug, or running gates before marking work done.
---

# Testing & Quality

Rules: `.claude/rules/testing.md`. Strategy: `docs/architecture/TESTING_STRATEGY.md`.

## Where each test lives
| Level | Tool | Location |
|---|---|---|
| DB (RLS, functions, chain, time logic) | pgTAP via `npx supabase test db` | `backend/supabase/tests/*.test.sql` |
| Backend unit | Vitest | `backend/src/**/*.test.ts` |
| Backend integration (HTTP → DB) | Vitest + `app.inject()` + the local Supabase | `backend/test/*.test.ts` |
| Mobile | jest-expo + `@testing-library/react-native` | `mobile/src/**/__tests__/` |
| Dashboard | Vitest + `@testing-library/react` | `dashboard/src/**/*.test.tsx` |

## pgTAP pattern
```sql
begin;
select plan(3);
-- fixtures (as postgres): users in auth.users, profiles via trigger, rooms, schedules
select tests.authenticate_as('staff-1');        -- helper: set local role authenticated + request.jwt.claims
select throws_ok($$ select * from public.rooms $$, '42501', null, 'staff cannot read rooms');
select is((public.record_scan(...))->>'result', 'created', 'first scan is created');
select is((public.record_scan(...))->>'result', 'duplicate', 'same scan_id is duplicate');
select * from finish();
rollback;
```
(Define helpers like `tests.authenticate_as` in a `00_helpers.test.sql`-style setup, or inline `set local role authenticated; set local request.jwt.claims = '…';`.)

## Backend integration pattern
- `test/helpers/setup.ts`: read the local URL and keys (env from `supabase status`), create users through the Auth admin API, sign in to get real JWTs, and call `buildApp()`.
- Each test file creates its own data with unique names, so tests don't depend on order.

## Gate commands
```bash
npm run typecheck --workspaces --if-present
npm run lint --workspaces --if-present
(cd backend && npx supabase test db)
npm test --workspaces --if-present
npm run build --workspaces --if-present
npm audit --omit=dev
```

## Report template
```
| Gate | Project | Command | Result |
| Typecheck | backend | npm run typecheck -w backend | ✅ 0 errors |
| DB tests | backend | npx supabase test db | ✅ 64/64 |
| Integration | backend | npm test -w backend | ❌ 1 failed: … |
| Mobile build | mobile | npx expo export | ⏭ not yet scaffolded |
```

## Rules
Every acceptance criterion maps to a test. The gates are run in this session with their real output shown. No skipped or weakened tests. Report failures honestly.
