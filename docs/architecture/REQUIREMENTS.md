# Requirements Catalogue — Cleaning Plan Manager

**Source of truth:** `docs/Cleaning_Plan_Task.pdf` (5 pages, "Full-Stack Developer Challenge", OrderKing Egypt).
**Status:** Draft — pending approval of `OPEN_QUESTIONS.md`.
**Convention:** `[Pn]` = page in the PDF. **Source = SPEC** means the requirement is stated in the PDF. **Source = DERIVED** means it follows from a SPEC requirement and must hold for that requirement to work. **Source = PROPOSED** means it's a design proposal that needs approval. Every PROPOSED item is mirrored in `OPEN_QUESTIONS.md`.

---

## 1. Technology constraints (SPEC, mandatory)

| ID | Requirement | Source |
|---|---|---|
| TC-01 | Mobile: Expo SDK (latest stable), React Native, TypeScript | SPEC [P1] |
| TC-02 | Mobile navigation: Expo Router | User instruction |
| TC-03 | Backend: Node.js + Fastify + TypeScript | SPEC [P1] |
| TC-04 | Database / Auth / Storage: Supabase (PostgreSQL + Supabase Auth + Storage) | SPEC [P1] |
| TC-05 | Dashboard: React (Vite) + TypeScript + Tailwind CSS | SPEC [P1] |
| TC-06 | TypeScript throughout the entire codebase | SPEC [P1] |
| TC-07 | Zod validation on every backend route | SPEC [P3] |
| TC-08 | JWT stored in Expo SecureStore | SPEC [P1] |
| TC-09 | QR scanning via `expo-camera` | SPEC [P1] |
| TC-10 | No ORM (no Prisma). Data access through Supabase client and SQL (functions, RLS) | User instruction |
| TC-11 | Repository has three sub-projects: `/mobile`, `/backend`, `/dashboard` | SPEC [P4] |

## 2. Functional requirements

### 2.1 Mobile — Authentication
| ID | Requirement | Source |
|---|---|---|
| FR-MA-01 | Login with email and password | SPEC [P1] |
| FR-MA-02 | Registration with name, email, password | SPEC [P1] |
| FR-MA-03 | Forgot password triggers a Supabase password-reset email | SPEC [P1] |
| FR-MA-04 | JWT stored in Expo SecureStore | SPEC [P1] |
| FR-MA-05 | Auto-logout on token expiry | SPEC [P1] — interpretation in Q-05 |
| FR-MA-06 | A destination for the reset link where the user sets a new password | DERIVED (FR-MA-03 can't complete without it) — Q-06 |

### 2.2 Mobile — Today's Rooms
| ID | Requirement | Source |
|---|---|---|
| FR-MR-01 | List of rooms assigned to the logged-in staff member for today | SPEC [P1] |
| FR-MR-02 | Each item shows name, floor, time window, status ∈ {due, done, overdue} | SPEC [P1] |
| FR-MR-03 | Search bar (by room name) | SPEC [P1] |
| FR-MR-04 | Filter tabs by floor and by status | SPEC [P1] |
| FR-MR-05 | Pull-to-refresh | SPEC [P1] |
| FR-MR-06 | Loading skeletons | SPEC [P1] |
| FR-MR-07 | Empty state | SPEC [P1] |

### 2.3 Mobile — QR Scan
| ID | Requirement | Source |
|---|---|---|
| FR-MS-01 | Every room has its own unique QR code | SPEC [P1] |
| FR-MS-02 | A cleaning counts **only** after scanning the room's QR on entry, with `expo-camera` | SPEC [P1] |
| FR-MS-03 | **No manual check-off**: the UI offers no way to mark a room done without a scan | SPEC [P1] |
| FR-MS-04 | After a scan: an optional checklist plus an optional photo, then a confirmation screen | SPEC [P1] — checklist content in Q-12 |
| FR-MS-05 | Camera-permission handling (request, denied, settings link) | DERIVED |

### 2.4 Mobile — Offline Scan Buffer
| ID | Requirement | Source |
|---|---|---|
| FR-MO-01 | With no network, the scan is queued locally with a client `scan_id` (UUID) and a timestamp | SPEC [P2] |
| FR-MO-02 | Queued scans show a "pending sync" badge | SPEC [P2] |
| FR-MO-03 | Queued scans auto-sync when the device is back online | SPEC [P2] |
| FR-MO-04 | Sync is safe to retry and never creates duplicate cleanings | SPEC [P2] |
| FR-MO-05 | The queue survives app restarts (persistent storage) | DERIVED (FR-MO-03 + video demo [P4]) |
| FR-MO-06 | A photo taken offline is kept locally and uploaded after the scan syncs | DERIVED (FR-MS-04 + FR-MO-01) — Q-14 |

### 2.5 Mobile — Navigation & Design
| ID | Requirement | Source |
|---|---|---|
| FR-MN-01 | Bottom tab bar: Rooms · Scan · History · Profile | SPEC [P2] |
| FR-MN-02 | History tab shows the user's scan history (paginated) | DERIVED from `GET /scans/my` [P2] |
| FR-MN-03 | Profile tab shows the user's profile and a logout action | DERIVED (tab named in FR-MN-01) — content in Q-27 |

### 2.6 Backend API (route list is SPEC [P2–P3])
| ID | Method & Route | Requirement | Auth |
|---|---|---|---|
| FR-API-01 | POST `/auth/register` | Register (name, email, password) | public |
| FR-API-02 | POST `/auth/login` | Log in, returns the JWT | public |
| FR-API-03 | POST `/auth/forgot-password` | Trigger the Supabase reset email | public |
| FR-API-04 | GET `/auth/me` | Current user profile including role | authenticated |
| FR-API-05 | GET `/rooms/my` | Rooms assigned to the current staff member, with today's due status | staff |
| FR-API-06 | GET `/rooms` | All rooms, including the QR token | admin |
| FR-API-07 | POST `/rooms` | Create a room and generate a unique QR token | admin |
| FR-API-08 | PATCH `/rooms/:id` | Update a room, or regenerate its QR | admin |
| FR-API-09 | POST `/rooms/:id/schedules` | Add a schedule: frequency, time window, assigned staff | admin |
| FR-API-10 | PATCH `/schedules/:id` | Update or deactivate a schedule | admin |
| FR-API-11 | POST `/scans` | Confirm a cleaning by QR token. **Idempotent on client `scan_id`** | staff |
| FR-API-12 | POST `/scans/sync` | Batch-sync the offline queue. **Duplicates return the existing scan** | staff |
| FR-API-13 | POST `/scans/:id/photo` | Upload a proof photo to Supabase Storage | staff (owner) |
| FR-API-14 | GET `/scans/my` | The current staff member's scan history, paginated | staff |
| FR-API-15 | GET `/scans` | All scans, filtered by room, staff, period | admin |
| FR-API-16 | GET `/reports/overdue` | Overdue and missed cleanings per schedule | admin |
| FR-API-17 | GET `/reports/proof` | Proof export per room and period, `format=pdf\|csv` | admin |
| FR-API-18 | GET `/audit/verify` | Verify the audit-log hash chain | admin |

**Endpoints the spec's screens need but doesn't list (PROPOSED — Q-08):**

| ID | Route | Why it's needed |
|---|---|---|
| FR-API-P1 | GET `/staff` (admin) | The dashboard's staff-assignment dropdown [P3] has no data source |
| FR-API-P2 | GET `/rooms/:id` (admin) | The room detail view and schedule list in the dashboard |
| FR-API-P3 | GET `/audit` (admin) | Proof Trail "audit log with room / staff / period filter" [P3] |
| FR-API-P4 | GET `/reports/summary` (admin) | Dashboard KPI cards [P3] |
| FR-API-P5 | POST `/auth/refresh` | Session continuity (depends on Q-05) |
| FR-API-P6 | POST `/auth/logout` | Server-side session revocation |

### 2.7 Backend — Cross-cutting
| ID | Requirement | Source |
|---|---|---|
| FR-BX-01 | Zod validation on every route (body, params, query) | SPEC [P3] |
| FR-BX-02 | Consistent error format `{ statusCode, error, message }` | SPEC [P3] |
| FR-BX-03 | Role-based access, cleaning staff vs admin, through **Supabase RLS + a JWT role claim** | SPEC [P3] |
| FR-BX-04 | Scan photos stored in Supabase Storage, **private bucket, signed URLs** | SPEC [P3] |
| FR-BX-05 | `.env` for all secrets, no hard-coded values | SPEC [P3] |

### 2.8 Database (SPEC [P3])
| ID | Table | Specified columns |
|---|---|---|
| FR-DB-01 | `profiles` | extends Supabase Auth: `name`, `role` |
| FR-DB-02 | `rooms` | `id`, `name`, `floor`, `qr_token` (unique), `is_active` |
| FR-DB-03 | `cleaning_schedules` | `id`, `room_id`, `assigned_to`, `frequency`, `window_start`, `window_end` |
| FR-DB-04 | `scans` | `id` (= client scan_id), `room_id`, `user_id`, `scanned_at`, `synced_at`, `checklist`, `photo_url` |
| FR-DB-05 | `audit_log` | `id`, `scan_id`, `actor_id`, `action`, `created_at`, `prev_hash`, `hash`. **Append-only** |
| FR-DB-06 | `cleaning_schedules.is_active` | DERIVED: "deactivate schedule" (FR-API-10) needs a flag the spec doesn't list |

### 2.9 Admin Dashboard (SPEC [P3])
| ID | Requirement |
|---|---|
| FR-D-01 | Login with Supabase Auth, **admin accounts only** |
| FR-D-02 | Dashboard KPI cards: cleanings today, overdue/missed rooms, staff on duty (definitions in Q-17) |
| FR-D-03 | Rooms & Schedules: create and edit rooms |
| FR-D-04 | Generate and **print** a unique QR per room |
| FR-D-05 | Manage schedules and staff assignment |
| FR-D-06 | Proof Trail: audit log with a room / staff / period filter |
| FR-D-07 | Proof Trail: overdue view |
| FR-D-08 | Proof Trail: PDF and CSV export |
| FR-D-09 | Sidebar navigation |
| FR-D-10 | Responsive layout (desktop and tablet) |
| FR-D-11 | Loading skeletons and toast notifications on all actions |
| FR-D-12 | Tailwind utility classes throughout, with a clean professional look |
| FR-D-13 | Audit chain verification is visible in the UI | DERIVED (FR-API-18 has no other consumer) |

### 2.10 Bonus (SPEC [P3], +5%)
| ID | Requirement |
|---|---|
| FR-B-01 | Live scan feed on the dashboard through Supabase Realtime |
| FR-B-02 | Push notification to the assigned staff member when a room becomes overdue (Expo Notifications) |
| FR-B-03 | Dark/Light theme on mobile and dashboard |

### 2.11 Deliverables (SPEC [P4–P5])
| ID | Requirement |
|---|---|
| DL-01 | Source on GitHub (or ZIP), with three sub-projects `/mobile /backend /dashboard` |
| DL-02 | A `README.md` in each sub-project with setup instructions, plus a `.env.example` |
| DL-03 | Seed data: ≥ 10 rooms on 2 floors, with schedules, plus one week of scans that includes ≥ 1 missed cleaning |
| DL-04 | Test credentials: one cleaning-staff account and one admin account |
| DL-05 | Walkthrough video (4–5 min, English, MP4): offline scan → queued → online auto-sync; dashboard proof trail → export; code structure plus one technical decision. Link in the README |
| DL-06 | **Mandatory** Strength Showcase video (2–3 min, English, MP4): one area, a live demo of 2–3 flows, a code look plus one decision. Link in the README. **Without it the submission isn't evaluated** |

## 3. Non-functional requirements

| ID | Category | Requirement | Source |
|---|---|---|---|
| NFR-01 | UX | "A good eye for design and UI/UX is a prerequisite — not a bonus." The mobile app must look polished | SPEC [P2] |
| NFR-02 | UX | Consistent colors, typography, spacing. No tutorial-style layouts | SPEC [P2] |
| NFR-03 | UX | Loading, error and empty states on **every** mobile screen | SPEC [P2] |
| NFR-04 | UX | Dashboard: skeletons, toasts, responsive design (desktop and tablet) | SPEC [P3] |
| NFR-05 | Security | Auth, RLS, input validation, "no leaks" (10% of the evaluation) | SPEC [P5] |
| NFR-06 | Security | Photos are never publicly reachable. Signed URLs only | SPEC [P3] |
| NFR-07 | Security | No secrets in code. Each sub-project has a `.env.example` | SPEC [P3–P4] |
| NFR-08 | Reliability | Offline scans are never lost and never duplicated | SPEC [P2] |
| NFR-09 | Integrity | The audit log is append-only and tamper-evident (hash chain) | SPEC [P3] |
| NFR-10 | Code quality | "Clean, typed, structured — no shortcuts" (30% of the evaluation) | SPEC [P5] |
| NFR-11 | Functionality | "All features work end-to-end as specified" (35%) | SPEC [P5] |
| NFR-12 | Effort | 8–12 hours expected. See the scope note in `IMPLEMENTATION_ROADMAP.md` | SPEC [P1] |
| NFR-13 | Performance | No numbers given. Proposed targets are in `TESTING_STRATEGY.md` §6 | PROPOSED — Q-29 |
| NFR-14 | Localization | Not specified. English UI assumed (videos are in English) | PROPOSED — Q-28 |

## 4. Evaluation weights (SPEC [P5])
Functionality 35% · Code Quality 30% · UI/UX 20% · Security 10% · Bonus +5%.

## 5. Explicitly NOT in the spec (don't build without approval)
Multi-tenancy or multiple facilities · admin self-registration · editing or deleting scans · geolocation or anti-spoofing beyond the QR · a staff role hierarchy (supervisor and so on) · in-app chat · offline viewing of the room list (the spec only requires offline *scans*) · Arabic/RTL.
