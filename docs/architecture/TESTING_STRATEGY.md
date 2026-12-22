# Testing Strategy

Status: Draft · Principle: **nothing is "done" until it's proven by a test or a recorded manual check that actually ran.** The tooling choices need approval (Q-30).

## 1. Test pyramid & tools
| Layer | Scope | Tool (proposed) |
|---|---|---|
| DB unit | RLS policies, RPCs, triggers, hash chain, occurrence/status logic | **pgTAP** through `supabase test db` (Supabase CLI) against the local stack |
| Backend unit | services, error mapping, CSV/PDF builders, time utilities, Zod schemas | **Vitest** |
| Backend integration | HTTP routes end-to-end through `fastify.inject()` against the **local Supabase** (real Postgres, Auth, Storage) | Vitest + `app.inject` |
| Mobile unit | sync engine state machine, queue repository, error classification, status merge, API client refresh | **jest-expo** + Jest (fake timers, in-memory SQLite or a repository mock) |
| Mobile component | screens' loading/empty/error/success states, filters, permission screens | **@testing-library/react-native** |
| Dashboard unit/component | pages, filters, forms, toasts, auth guard | **Vitest** + **@testing-library/react** (+ MSW for API mocking, optional) |
| E2E (optional, approval) | the mobile offline → sync flow · dashboard proof export | Maestro (mobile) · Playwright (dashboard) |
| Manual (recorded) | the device airplane-mode demo, QR print → scan, both videos | a checklist in §7 |

## 2. Test data & environments
- **Local Supabase** (`supabase start`, Docker) for the integration and DB tests. `supabase db reset` applies migrations + the seed for a clean state. **Never** run tests against a hosted or shared project (Q-04).
- Test users are created per suite through the Auth admin API (service role, **test env only**), with fixed UUIDs where needed.
- Time-dependent tests inject "now" (a `p_now` parameter on the occurrence functions, or a fixed clock in Node) instead of depending on the wall clock.

## 3. Quality gates (per sub-project; must pass before any task is marked done)
| Gate | backend | mobile | dashboard |
|---|---|---|---|
| Typecheck (`strict`) | `npx tsc --noEmit` | `npx tsc --noEmit` | `npx tsc --noEmit` (or `tsc -b`) |
| Lint | `npm run lint` | `npx expo lint` | `npm run lint` |
| Unit/integration | `npm test` | `npm test` | `npm test` |
| DB | `supabase test db` | — | — |
| Build | `npm run build` | `npx expo-doctor` + `npx expo export --platform android` | `npm run build` |
| Security | `npm audit --omit=dev` | same | same |

## 4. Critical test cases

### 4.1 Auth & authorization
- register → profile role = `staff` even if the body contains `role: "admin"` (400, strict schema) · duplicate email → generic 409 · login wrong password → 401 generic · 6th login in a minute → 429 · forgot-password for an unknown email → same 202.
- **Route matrix test:** for every route × {anon, staff, admin} → the expected 401/403/2xx (generated from the USER_ROLES §2 table).
- An expired JWT → 401 `AUTH_TOKEN_INVALID` · a tampered signature → 401 · a missing `app_role` claim → 403.
- RLS (pgTAP, `set local role authenticated` + `request.jwt.claims`): staff can't select `rooms`, other users' scans, or `audit_log`. Staff can't insert into `scans` directly. Staff can't update their own `role`. Anon gets nothing.
- Staff response schemas never include `qrToken` (a snapshot or schema assertion).

### 4.2 Scans & idempotency (highest priority)
- POST /scans valid → 201 `created` + exactly one audit entry.
- The same `scanId` again → 200 `duplicate`, the same body, no new audit entry.
- **Concurrency:** 20 parallel requests with the same `scanId` → 1 row, 1 audit entry, 1×201 + 19×200.
- The same `scanId` from another user → 409 `SCAN_ID_CONFLICT`. The same `scanId` with another room's token → 409.
- An invalid token, or an inactive room → 422 `QR_TOKEN_INVALID`. An unassigned room → 403 `ROOM_NOT_ASSIGNED` (Q-11a, approved). A token rotated **after** the scan's `scanned_at` → accepted on sync; the same old token used **after** rotation → 422 `QR_TOKEN_INVALID` (D-15, OFFLINE §10). A `clientClockOffsetMs` of 3 min → accepted with `clockSuspicious = true`; 10 min ahead of the server → 422 `SCANNED_AT_OUT_OF_RANGE` (D-17).
- `scannedAt` 10 min in the future → 422. 8 days old → 422 (per Q-16b).
- `/scans/sync` with mixed items (created, duplicate, three kinds of rejected, an in-batch duplicate) → the correct per-item results, and the valid ones persist even though others fail.
- A 101-item batch → 400.
- Retry after a QR regeneration of an already-synced scan → `duplicate` (not `QR_TOKEN_INVALID`).

### 4.3 Schedules, windows, statuses (time logic)
- Boundary inclusivity: a scan exactly at `window_start` and exactly at `window_end` → `done`. One second after the end → not done.
- `due` before and during the window, `overdue` after the window today, `missed` for past days.
- Weekly schedules only produce occurrences on `days_of_week`.
- A schedule created today doesn't produce `missed` for yesterday.
- **Time zone:** Africa/Cairo observes DST again (since 2023). Test occurrences on the DST transition dates. Local-midnight boundaries: a scan at 23:59 local vs 00:01 local.
- Deactivated schedules don't appear in `/rooms/my` or in future occurrences, but their history remains in reports.
- A late scan (outside the window) appears as `lateScan` in `/reports/overdue` and doesn't flip the status to `done`.

### 4.4 Photos & storage
- A JPEG, PNG or WebP under 5 MB → 200 + a signed URL that works and expires (a request after the TTL fails).
- A PDF renamed to `.jpg` → 415 (magic bytes). 6 MB → 413. A photo for another user's scan → 404. A second photo → 409 (per Q-14).
- The object lands at `{uid}/{scanId}.ext`. A direct public URL to the object is denied.
- A simulated RPC failure after the upload → the object is removed (compensation).

### 4.5 Audit chain
Covered in AUDIT_LOG_DESIGN §8: a correct hash, a contiguous chain under concurrency, mutations blocked for all roles, and each tamper type detected with the correct `reason` and `firstInvalidId`.

### 4.6 Reports & export
- `/reports/overdue` over the seed week returns the seeded missed occurrence.
- A proof CSV: the header columns, one row per scan, a missed section, CSV-injection escaping (a room named `=HYPERLINK(...)` is exported prefixed with `'`).
- A proof PDF: generated, the content type is right, it isn't empty, and it contains the head hash (parse the text with a PDF text extractor in the test, optional).

### 4.7 Mobile
- Sync engine (pure unit, fake API and clock): every transition in the OFFLINE §4 diagram · backoff growth and cap · single-flight under 5 simultaneous triggers · the startup reset of `syncing` · 401 → refresh → retry · refresh failure → logout and the queue kept · another user's items aren't synced.
- Screens: Rooms (skeleton, empty-none, empty-filtered, error-retry, filters + search combined, pending badge), Scan (permission undetermined/denied/granted, invalid QR toast, debounce), History (pending section + infinite list), Login/Register (validation, 401, 429).
- Accessibility: key controls have role + label (RNTL `getByRole`).

### 4.8 Dashboard
- The auth guard redirects anonymous users. A non-admin login → signed out + toast.
- Rooms CRUD forms: validation, 409 inline, the success toast. The regenerate confirm dialog.
- Schedule form: `end > start`, days required for weekly.
- Proof Trail: filters sync to the URL. The export triggers a download. Verify shows both result banners.
- KPI cards: skeleton → values. An error with retry.

## 5. Regression & bug policy
Every bug starts with a failing test that reproduces it. The fix makes it pass. Tests are never skipped or loosened without approval (`.only` / `.skip` are blocked by lint).

## 6. Performance targets (PROPOSED, Q-29)
`GET /rooms/my` p95 < 300 ms locally with seed data · `/scans/sync` of 100 items < 2 s · Rooms list scrolls at 60 fps with 100 items on a mid-range Android · the dashboard first contentful paint < 2 s on a local build.

## 7. Manual demo checklist (mirrors the video requirements [P4–P5])
1. Fresh clone → follow each README → the seed → log in with the test staff and admin accounts.
2. The phone in **airplane mode** → scan a printed QR → "Saved — will sync" + a pending badge.
3. Kill and reopen the app (still offline) → the item is still pending.
4. Disable airplane mode → auto-sync within seconds → the badge clears → the room shows `done`.
5. Dashboard → Proof Trail → find the scan (the `synced_at` badge shows it was offline) → export PDF and CSV for that room → open both.
6. Verify chain → valid.
7. (Bonus) The live feed shows the scan arriving. An overdue push notification. A theme toggle.

## 9. P1 verification record (2026-12-20)
Run on the local Supabase stack (CLI 3.7.0, Postgres 17) after a clean `supabase db reset`. All numbers below come from real runs in this session.

### 9.1 Results
| Suite | Command | Result |
|---|---|---|
| pgTAP (database) | `npm run db:test -w backend` | 9 files, **124 tests, all pass**. Run twice: on a clean database, and again after the integration tests had added data |
| HTTP integration | `npm run test:db-integration -w backend` | **13 tests, 13 pass**, about 5 s |
| Dependency audit | `npm audit --omit=dev` | 0 vulnerabilities |
| Seeded audit chain | `verify_audit_chain()` as admin | `valid: true`, also after the integration tests (128 entries) |

### 9.2 What the integration tests prove
| Requirement | Test | Evidence |
|---|---|---|
| Idempotency under concurrency | 20 parallel `record_scan` calls with one `scanId`, as separate HTTP requests with the staff JWT | Exactly 1 `created`, 19 `duplicate`, 1 `scans` row, 1 `audit_log` row |
| Retry storm | 10 parallel retries of an existing scan | All `duplicate`, still 1 audit entry |
| Chain under concurrency | 20 parallel scans with different ids | 20 distinct audit ids, `verify_audit_chain()` valid (no gap, no broken link) |
| Cross-user reuse of a `scanId` | Two staff race on one id | Never more than one row, never two `created` |
| Real upload | Staff uploads a JPEG to `scan-photos/{uid}/{scanId}.jpg`, links it with `attach_scan_photo`, reads it through a signed URL | 200, the bytes round-trip unchanged, the scan stores the path and not a URL |
| Photo immutability | Second `attach_scan_photo`; overwrite, upsert and delete by the owner | `PHOTO_ALREADY_ATTACHED`; each write is refused with 403 and the object is unchanged |
| Anonymous access | Upload, download, sign without a user token | Upload refused by RLS (403), download not found (404), signing refused |
| Private bucket | The public URL for the object | 404 (`Bucket not found`) |
| Cross-user isolation | Staff 2 reads, signs, lists and uploads into staff 1's folder | Read is 404 (no existence leak), upload is 403, listing is empty |
| Admin read | Admin downloads a staff photo | 200 and identical bytes |
| Bucket limits | `text/plain`, and 5 MB + 1 byte | 415 and 413 |

Storage reports the real status code inside the response body and uses HTTP 400 for errors, so the tests read `statusCode` from the body and don't rely on `!ok` alone.

### 9.3 Mutation checks (do the tests fail when a protection is removed?)
Each mutation was applied to the local database only, then undone with `supabase db reset`.
| Mutation | Result |
|---|---|
| Storage insert policy without the folder check, plus a read policy open to every signed-in user | Tests 10 and 11 **failed** (cross-user read and cross-folder upload). The other 11 passed |
| Advisory lock removed from the audit trigger | Test 2 **failed** with a real `duplicate key value violates unique constraint "audit_log_pkey"`. Two later tests failed as a consequence |

So the 20-way concurrency tests are sensitive to the lock, and the Storage tests are sensitive to the policies.

### 9.4 Design check
These tests found no design problem, so the architecture is unchanged. The one real defect found in P1 (the missing execute grant on `generate_qr_token`) was fixed in the migration earlier and is covered by pgTAP test 3.

### 9.5 Not covered yet (stated, not hidden)
- **Fastify path.** Concurrency and Storage were tested through PostgREST and the Storage API with user JWTs. The API's own upload route (multipart, then `attach_scan_photo`, with compensation on failure) is P2 and needs its own tests.
- **More than 20 parallel requests**, and sustained load. Performance targets in §6 are not measured yet.
- **Signed-URL expiry.** The URL was used within its lifetime. Expiry after the TTL was not tested.
- **Hosted Supabase.** The hook, Storage and Auth settings were verified on the local stack only.
- **Email confirmation and password rules** through the Auth API (min 8, letters and digits) are configured but not exercised by a test.

## 10. P2 verification record (2026-12-20)
Run on the local stack after a clean `supabase db reset`, and again in the worst-case order (API tests first, so the database holds extra rows). All numbers come from real runs in this session.

### 10.1 Results
| Gate | Command | Result |
|---|---|---|
| Typecheck | `npm run typecheck -w shared` and `-w backend` | clean |
| Lint | `npm run lint -w backend` (strict, type-checked) | clean |
| Unit tests | `npm test -w backend` (`test/unit`) | 35 pass, no database needed |
| API integration | `npm test -w backend` (`test/integration`, `app.inject` against the local stack) | 62 pass (97 in total with unit) |
| Database | `npm run db:test -w backend` | 164 pass (124 from P1 + 40 for the P2 functions) |
| P1 HTTP integration | `npm run test:db-integration -w backend` | 13 pass |
| Build | `npm run build -w backend`, then `node dist/server.js` | builds; the compiled server answers `/health`, login, `/audit/verify`, `/reports/summary` |
| Dependencies | `npm audit --omit=dev` | 0 vulnerabilities |

### 10.2 Coverage per route
Every route has success, validation (400), unauthenticated (401) and wrong-role (403) cases, plus its domain errors.
| Area | Highlights |
|---|---|
| Auth | register (201, generic 409, password policy, client-sent `role` refused), login (role from profile, identical 401 for wrong password and unknown email), forgot-password (always the same 202), me, refresh, logout (a logged-out session can't be refreshed), rate limit (6th login in a minute → 429) |
| Tokens (unit, HS256) | expired, wrong audience, wrong issuer, garbage → 401; no `app_role` → 403; `role: service_role` does not grant admin |
| Rooms | `/rooms/my` (hash, never the token; ±1 day; filters), admin list (pagination cap, literal search), create (server token, 409 duplicate per floor), rotate QR (audited), 404s |
| Schedules | weekly/daily rules, assignee must be staff, inactive room 409, deactivate in place, structural change replaces with a new id (D-12) |
| Scans | 201 then 200 (first write wins), **20 parallel requests → one 201, nineteen 200, one row, one audit entry**, clock flag, 422/403/409 domain errors, checklist key check, server-controlled fields refused |
| Sync | mixed batch with per-item codes, whole-batch retry is safe, 1–100 items |
| Photos | private upload + working signed URL, immutable (409), type from bytes (415), size (413), field name (400), not multipart (415), other user's scan (404), **compensation: linking fails → the uploaded object is removed**, an object left by an interrupted attempt is linked |
| Reports | overdue/missed with names and sorting, 93-day limit, summary KPIs, proof CSV (columns, file name, chain anchor, **formula injection neutralised**), proof PDF |
| Audit | list with actor and room, filters, verify valid |
| Errors and HTTP | spec error shape on 404, unknown fields named in `details`, malformed JSON 400, body over 1 MB 413, request id echoed or generated, CORS allow-list, security headers, Auth outage → 500 (never "wrong password") |

### 10.3 Mutation checks
| Mutation | Result |
|---|---|
| Photo compensation removed | the compensation test **failed** |
| Role guard lets everyone through | 3 role tests **failed** |

Both sources were restored and compared byte for byte afterwards.

### 10.4 Bugs found by the tests and fixed
- `rooms.qr_token` defaults to a function that `authenticated` couldn't execute (found in P1).
- Login and refresh turned an Auth outage into "invalid credentials". Now only GoTrue's own 4xx answers give 401, and anything else is a 500.
- Storage errors carry the real code in `statusCode` (HTTP status is always 400). The duplicate, 413 and 415 handling read the wrong field.
- The seed test and the P1 HTTP tests depended on what other tests had added. They now check the seed's own rows.

### 10.5 Not covered yet
- The dashboard and the mobile app (P3/P4).
- A real email for forgot-password: the API call is tested, delivery is not (local Mailpit not checked).
- Request time when the database is down (Q-38): reads wait instead of failing fast.
- Load beyond 20 parallel requests, and the performance targets in §6.
- A hosted Supabase project (JWKS issuer, hook, Storage), only the local stack.
- An access token after logout stays valid until it expires (max 1 h). That is how stateless JWTs work, and it is documented, not tested as a defect.

## 11. Q-37 and Q-38 verification record (2026-12-20)
After the owner's decisions D-37 (versioned checklists) and D-38 (fail fast, 503). Same rules as §9–§10: real runs, a clean reset first, then the worst-case order.

### 11.1 Results
| Gate | Result |
|---|---|
| Typecheck (`shared`, `backend`) and lint | clean |
| Vitest | **118 pass**: 46 unit, 72 integration (was 97) |
| pgTAP | **185 pass** (was 164): 21 new in `11_checklist_versions.test.sql` |
| P1 HTTP integration | 13 pass |
| pgTAP again, after the API tests left their data | 185 pass |
| Build | builds; `checklist.js` and `unavailable.js` are in `dist/` |
| `npm audit --omit=dev` | 0 vulnerabilities |

No earlier test had to be weakened. Two existing tests were updated to the new behaviour, on purpose: the `record_scan` signature in the security baseline (one more parameter), and the unit test for an unreachable Auth service, which now expects 503 instead of 500 (D-38).

### 11.2 Q-37: a template change while scans are queued offline
| Test | Where | Evidence |
|---|---|---|
| A scan made with version 1, including an item removed in version 2, syncs after version 2 is published | pgTAP 11, `checklist-versions.test.ts` | `created`, `checklistVersion` = 1, snapshot keeps the removed item |
| A new scan is checked against the new version | both | an item not in the declared version → `VALIDATION_FAILED` per item (sync) or 400 with `checklist.0.key` (POST) |
| An unknown version is refused | both | `VALIDATION_FAILED` |
| No declared version (older clients): any published key is accepted, an unknown key is refused | pgTAP 11, unit | as described |
| Templates are immutable, publishing is admin-only and validated | pgTAP 11, integration | update blocked; staff → `FORBIDDEN`; empty, repeated or malformed keys → `VALIDATION_FAILED` |
| The version is attested | pgTAP 11, integration | in the audit payload; `verify_audit_chain()` stays valid |

The integration test publishes the original items again at the end, so the other tests see the same template content.

### 11.3 Q-38: Supabase doesn't answer
The full app runs against an upstream that accepts connections and never answers (`DB_TIMEOUT_MS` = 300 ms), and against a closed port.
| Test | Evidence |
|---|---|
| A read fails fast | 503 `SERVICE_UNAVAILABLE` with the clear message, in under 1.8 s |
| A GET the library could have retried is sent once | exactly 1 request reached the upstream |
| `POST /scans` (a write) is sent exactly once | exactly 1 `record_scan` request, also after waiting for a possible retry |
| `POST /scans/sync` is sent once, the whole request is 503 | the mobile client keeps its queue and retries later (503 is retryable) |
| Auth not answering | 503, not "invalid credentials" |
| Health | 503 `{ status: "error", db: "error" }` |
| Connection refused | 503 in under 1.5 s |
| Unit: no HTTP response (`status: 0`), PGRST000–003, and the error classes of auth-js / storage-js map to 503; ordinary errors stay 500 | 6 tests |

### 11.4 Not covered
- A real database outage on the local stack (stopping the container mid-request). The unresponsive upstream reproduces the client-side behaviour without disrupting the shared stack.
- Storage timing out in the middle of an upload. The mapping is unit-tested; the whole flow is not.

## 12. P3 mobile verification record (2026-12-20)

### 12.1 Results (all run in this session)
| Check | Command | Result |
|---|---|---|
| Typecheck | `npm run typecheck -w mobile` | OK |
| Lint | `npx expo lint` (in `mobile/`) | OK, 0 problems |
| Unit + component | `npm test -w mobile` | 8 suites, **69 passed** |
| Integration (real API + local Supabase) | `npm run test:integration -w mobile` | **9 passed** |
| Expo health | `npx expo-doctor` | 20/20 checks passed |
| Build | `npx expo export --platform android` | OK, Hermes bundle about 4.1 MB. A scan of the bundle found no secret keys or demo passwords |
| Backend regression | typecheck, lint, `npm test -w backend`, `npm run db:test -w backend` | OK · OK · 118/118 · pgTAP 185/185 |
| Security | `npm audit --omit=dev` | 0 high, 0 critical, 20 moderate. All 20 are inside the Expo SDK dependency chain (minimatch/glob through `@expo/fingerprint` and jest); the only fix offered downgrades the SDK. Accepted as non-blocking (the rule blocks only high/critical) |

### 12.2 What the integration suite proves
The app's own `SessionManager`, `ApiClient` and `SyncEngine` run against the real Fastify API (`backend/dist`, port 3997) and the local stack:
offline scan → back online → exactly 1 server scan · answer lost after commit → retry → `duplicate`, 1 row · crash in the middle of a sync → recovery → synced once · checklist version and clock offset reach the server · photo upload retried after a dropped connection, served as a signed URL · a refused photo → `failed`, the scan still counts · a mixed batch (`SCAN_ID_CONFLICT`, `QR_TOKEN_INVALID`, `ROOM_NOT_ASSIGNED`, plus a valid scan) → per-item results, no retry loop · an expired access token → silent refresh · a rejected refresh → auto-logout, queue kept, synced after logging in again.

### 12.3 Not covered
- No run on a physical device or emulator: camera scanning, SecureStore, expo-sqlite on a device, file storage and image compression, NetInfo/AppState triggers, haptics and the on-screen look were not exercised.
- The SQLite queue store is not run in tests (no native module under jest). The engine is tested through the in-memory store, which follows the same contract.
