---
paths:
  - "**/*.test.ts"
  - "**/*.test.tsx"
  - "**/*.test.sql"
  - "**/test/**"
  - "**/__tests__/**"
  - "**/.maestro/**"
---
# Testing Rules

- Tests verify behaviour through public interfaces. Use Arrange–Act–Assert, one behaviour per test, and descriptive names.
- Deterministic: inject "now" (SQL functions take a `p_now` parameter, Node code takes an injected clock), no real network except the **local** Supabase stack, no order dependence.
- **Never** `.skip`, `.only`, or delete a failing test without approval.

## Database (pgTAP)
- Files `backend/supabase/tests/*.test.sql`, run with `npx supabase test db`. Wrap each file in `begin; select plan(n); … select * from finish(); rollback;`.
- Impersonate users with `set local role authenticated; set local request.jwt.claims = '{"sub":"…","app_role":"staff",…}';`.
- Cover: RLS allow and deny per role (incl. `anon`), every SECURITY DEFINER function's success and error codes, the audit chain integrity and tamper detection, and time-window edge cases.

## Backend (Vitest)
- Unit: pure helpers (errors, csv, time). Integration: `buildApp()` + `app.inject()` against the local Supabase stack with real users created through the Auth admin API in the test setup.
- Every route: success, 400, 401, 403, and its domain errors. The idempotency concurrency test for scans.

## Mobile (jest-expo + RNTL) / Dashboard (Vitest + Testing Library)
- Query by role or label. A fresh QueryClient per test with `retry: false`. Mock the network at the API-client boundary.
- The sync engine gets exhaustive unit tests (every state transition, backoff, single-flight, logout keeping the queue).

## Reporting
Report real numbers from real runs. "Tests pass" without command output isn't acceptable.
