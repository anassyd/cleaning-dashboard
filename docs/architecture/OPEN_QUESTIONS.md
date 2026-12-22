# Open Questions, Ambiguities & Decisions

Status: **Decided.** The project owner accepted the recommended defaults on 2026-12-20, with four clarifications (marked **[clarified]**). Each decision is recorded in `DECISIONS.md` under the D-xx ID shown in the **→** line. Items still needing a business answer are listed at the end.

Legend: ✅ decided · 🟡 decided, business input still needed · ✏️ decided with a clarification.

Sub-items are referenced by their label everywhere in the docs: Q-07b, Q-11a/b/c, Q-13b, Q-16a/b/c/d.

## A. Environment & stack

**Q-01 ✅ Align the environment with the spec stack.** NestJS/Prisma → Fastify/Supabase, `/mobile /backend /dashboard`.
→ D-01. Applied to CLAUDE.md, rules, agents and skills. Remaining mismatches are listed in the readiness report.

**Q-02 ✅ Approve the supporting libraries** (the list is in `DECISIONS.md`, D-02).
→ D-02. Each library is installed only in the phase that needs it.

**Q-03 ✅ Shared code package:** `shared/` workspace with Zod schemas and types.
→ D-04.

**Q-04 ✅ Supabase environment:** local CLI for development and tests; `supabase/` in `backend/supabase/`. Hosted only with approval.
→ D-03.

## B. Authentication

**Q-05 ✅ "Auto-logout on expiry":** silent refresh through Supabase. Auto-logout only when the session can't be renewed. Queue kept on logout. Access TTL stays at the default 3600 s.
→ D-06. Resolves C-1.

**Q-06 ✅ Password-reset page:** a public `/reset-password` page in the dashboard.
→ D-07. Resolves C-11.

**Q-07 ✅ Admin creation:** seed or SQL only. Test credentials in the README, with fake `@cleaningplan.test` domains.
→ D-08.

**Q-09 ✅ Password policy:** 8–72 characters, a letter and a digit. Email confirmation disabled for the challenge, with a README note.
→ D-09.

## C. API & contract

**Q-08 ✅ Extra endpoints:** `GET /staff`, `GET /rooms/:id`, `GET /audit`, `GET /reports/summary`, `POST /auth/refresh`, `POST /auth/logout`, `GET /health`.
→ D-10. Resolves C-6, C-7.

**Q-22 ✅ Error and success format:** `{statusCode, error, message, code?, details?}`. Successes are plain resources or `{items, page, pageSize, total}`.
→ D-22.

**Q-23 ✅ No API prefix.** Routes exactly as in the spec.
→ D-11.

## D. Data model & scheduling

**Q-10 ✅ Frequency:** `daily` or `weekly` with `days_of_week` (ISO 1–7).
→ D-12.

**Q-10b ✅ Room floor:** integer. Room name unique per floor (case-insensitive).
→ D-12.

**Q-10c ✅ Overnight windows:** not supported (`window_end > window_start`).
→ D-12.

**Q-10d ✅ Time zone:** `Africa/Cairo`, configured in the database. UTC storage.
→ D-13.

**Q-10e ✅ Schedule edits:** a change to window, frequency or assignee deactivates the old schedule and creates a new one. Changing only `isActive` updates in place.
→ D-12.

**Q-27b ✏️ Audit scope and `payload`** (**[clarified]** the chain's limits are documented honestly). The `payload` is hashed. Admin actions are logged with `scan_id = null`. The chain is tamper-evident, not tamper-proof: it does not protect against a database owner or superuser, and anchoring relies on exported head hashes.
→ D-18. Resolves C-9.

**Q-25 ✅ Staff deactivation:** out of scope. Removing a staff member's schedules removes their rooms.
→ D-24.

## E. Scanning rules

**Q-11 ✏️ Scan acceptance** (**[clarified]** the QR-rotation rule changed).
- (a) A staff member must be assigned to the room (an active schedule) → 403 `ROOM_NOT_ASSIGNED`. ✅
- (b) **Token history instead of rejection.** A rotated token is retired and kept. An offline scan made before the rotation is accepted when it syncs. A scan made with the old code after the rotation is rejected with `QR_TOKEN_INVALID`. ✏️ → D-15.
- (c) A photographed QR can be used during its validity period. Documented as a known limitation, with no extra anti-spoofing. ✅ → D-19.

**Q-15 ✅ Repeated scans:** a 5 s client debounce per QR. The server stores every scan. KPIs count distinct done occurrences.
→ D-14.

**Q-16 ✅ Status rules:**
- (a) Any staff member assigned to the room, inside the window, satisfies the occurrence. ✅
- (b) `scannedAt` accepted within `[now − 7 days, now + 5 min]`. ✏️ **[clarified]** Both client and server timestamps are stored, and a clock-skew flag is set when the device clock is more than 2 min off. Suspicious scans are flagged, not rejected. → D-17.
- (c) A late scan stays overdue/missed and is shown as `lateScan`. No fourth status. ✅
- (d) Definitions of `overdue` and `missed` accepted. ✅
→ D-19. Resolves C-12, C-15.

**Q-12 ✏️ Checklist** (**[clarified]** configurable, and the defaults are not confirmed requirements). Items are stored in `app_settings` and snapshotted per scan. The four defaults are engineering defaults.
→ D-16. 🟡 **The real items must come from the business.** Resolves C-14 structurally.

**Q-13 ✅ Photos:** one per scan, ≤ 5 MB, compressed on the device to ≤ 1600 px / JPEG 0.7. No server re-encoding.
→ D-21.

**Q-14 ✅ Photo immutability and queue policy:** a photo is immutable once attached (409 on a second upload). Rejected items can be dismissed and are kept 7 days locally. Items from another account wait for that account.
→ D-21, D-14.

**Q-19 ✅ Offline room list:** the last `/rooms/my` response is persisted. No background sync.
→ D-14.

**Q-20 ✅ QR payload:** `cpm:v1:<token>`. Staff never receive `qr_token`, only `qrTokenHash`.
→ D-20.

## F. Dashboard & reports

**Q-17 ✅ KPI definitions:** cleanings today = done occurrences; overdue/missed = distinct rooms; staff on duty = distinct staff with an occurrence scheduled today.
→ D-19. Resolves C-8.

**Q-18 ✅ QR print layout:** single room and "print all" (4 per A4 page), with name, floor and "Scan on entry".
→ D-27.

**Q-18b ✅ Photos in the proof PDF:** no images embedded. "Photo: yes" and the scan ID only.
→ D-27.

**Q-26 ✅ Admins on mobile:** the mobile app is for staff only. Admins are directed to the dashboard.
→ D-24.

**Q-27 ✅ Profile tab:** name, email, role, sync status, logout. Theme switch as a bonus.
→ D-24.

## G. Bonus, quality, process

**Q-21 ✅ Bonuses:** dark/light theme and the Realtime feed first. Push notifications only if time remains.
→ D-23.

**Q-24 ✅ Brand and visual identity (answered 2026-12-21, D-42: the owner's reference design).** The proposed default is the app name "Cleaning Plan", a navy and coral palette, and the system font or Inter. **Waiting for the owner's preference.** P3 uses the proposed default (tokens in `mobile/src/theme/tokens.ts`); changing it later means changing tokens only.

**Q-28 ✅ Language:** English only, no RTL.
→ D-25.

**Q-29 ✅ Performance targets:** as in TESTING_STRATEGY §6.
→ D-25.

**Q-30 ✅ Test tooling:** Vitest, jest-expo with RNTL, pgTAP via `supabase test db`. Maestro and Playwright optional.
→ D-25.

**Q-31 ✅ Git and delivery:** `git init` done. The user creates the GitHub repository. Nothing is deployed.
→ D-26.

**Q-32 ✅ Quality versus the 8–12 h expectation:** Must scope first, with production-grade structure and security. Then Should tests. Then bonuses.
→ D-26.

---

## I. Opened by the P1 implementation (need the owner's decision)

**Q-33 ✅ Late-scan search range (approved 2026-12-20).** Q-16c and D-19 say a scan after the window is shown as `lateScan`, but not how far after. P1 uses **the same facility day, after the window end, before the next midnight** (`schedule_occurrences`). Approve, or give another range.

**Q-34 ✅ Status for future days (approved 2026-12-20).** The status set is due / done / overdue / missed. A future day is reported as `due`. No `upcoming` status was added. Approve or ask for one.

**Q-35 🟡 `completedScan` shape.** `/rooms/my` returns `completedScan: { id, scannedAt }`, a smaller shape than the full `Scan` in the API spec. Approve, or ask for the full scan.

**Q-36 ✅ Demo credentials in a committed seed (approved 2026-12-20, with conditions: local only, never in production or on a hosted Supabase project, and stated explicitly in the README).** D-29 commits public demo passwords to `seed.sql` so the local demo works, as DL-04 requires. The security rule says secrets never go in committed code. These are public demo passwords, but the owner should confirm the choice.

## J. Opened by the P2 implementation

**Q-37 ✅ Checklist keys after a template change (decided 2026-12-20 → D-37: versioned templates, each scan checked against its own version).** The API rejects checklist keys that are not in the current template (API_SPECIFICATION §5). If the template changes while a device is offline, that device's queued scans with old keys are rejected as `VALIDATION_FAILED`, and that is a permanent rejection. Keep it strict, or accept unknown keys (and store them as sent)?

**Q-38 ✅ Request time when the database is down (decided 2026-12-20 → D-38: configurable time limit, 503, no automatic retries).** With the database unreachable, supabase-js read requests wait instead of failing fast (seen in a mutation test). Add an explicit request timeout to the database calls (for example 10 s → 503)?

## H. Contradictions in the specification

| # | Finding | Resolution |
|---|---|---|
| C-1 | "Auto-logout on expiry" conflicts with an offline-first workflow | Q-05 → D-06 |
| C-2 | Supabase reserves the `role` claim | A custom `app_role` claim via the Auth Hook (SECURITY §2) |
| C-3 | `photo_url` vs "private bucket, signed URLs" | Store the path, sign on read → D-21 |
| C-4 | "Deactivate schedule" with no `is_active` column | `is_active` added → D-12 |
| C-5 | `frequency` values undefined | Q-10 → D-12 |
| C-6 | No endpoint lists staff | Q-08 → D-10 |
| C-7 | Proof Trail has no audit-list endpoint | Q-08 → D-10 |
| C-8 | KPIs "staff on duty" and "overdue / missed" undefined | Q-17, Q-16 → D-19 |
| C-9 | `audit_log` hashes only `scan_id` | Q-27b → D-18 |
| C-10 | Dashboard uses Supabase Auth directly, the API also has `/auth/login` | Both valid. The dashboard uses supabase-js (needed for Realtime). Mobile uses the API (DASHBOARD §2) |
| C-11 | "Forgot password" has no reset destination | Q-06 → D-07 |
| C-12 | "missed" undefined | Q-16d → D-19 |
| C-13 | Repo environment (NestJS/Prisma) contradicts the spec | Q-01 → D-01 |
| C-14 | Checklist content unspecified | Q-12 → D-16 (🟡 real items needed) |
| C-15 | Late scans not addressed | Q-16c → D-19 |
