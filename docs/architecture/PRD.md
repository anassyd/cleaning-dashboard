# PRD — Cleaning Plan Manager

**Status:** Draft — pending decisions in `OPEN_QUESTIONS.md` · **Owner:** product-manager · **Last updated:** 2026-12-20
**Source:** `docs/Cleaning_Plan_Task.pdf`. Requirement IDs refer to `REQUIREMENTS.md`.

## 1. Problem & goal
Facilities need **verifiable proof** that each room was cleaned on schedule. Manual check-off can't be trusted. The goal is one connected system:
- **Cleaning staff** prove presence by scanning a room's unique QR code on a mobile app, even without network.
- **Admins** manage rooms, schedules and assignments, see what's overdue or missed, and export a tamper-evident proof trail.

## 2. Users / roles
| Role | Description | Channel |
|---|---|---|
| `staff` (cleaning staff) | Cleans assigned rooms, scans QR codes, attaches checklist and photo | Mobile app |
| `admin` | Manages rooms, QR codes, schedules and assignments. Audits proof | Web dashboard |
Full matrix: `USER_ROLES_AND_PERMISSIONS.md`. How admins are created is in Q-07.

## 3. Scope
### In scope (SPEC)
Mobile app (auth, today's rooms, QR scan, checklist and photo, offline buffer with auto-sync, history, profile) · Fastify REST API (the 18 routes listed in the spec plus the proposed additions in Q-08) · Supabase schema with RLS, private storage, and a hash-chained audit log · Admin dashboard (login, KPIs, rooms and schedules with QR printing, proof trail with export and chain verification) · seed data, test accounts, READMEs, videos.
### Bonus (SPEC, optional, +5%)
Realtime scan feed · overdue push notifications · dark/light theme.
### Out of scope
Multi-site or multi-tenant setups · scan editing or deletion · geofencing or anti-spoofing beyond the QR · production deployment · localization beyond English (Q-28).

## 4. User stories & acceptance criteria

### Epic A — Authentication
**US-A1 Register (staff).** As a new cleaner, I want to register with my name, email and password so that I can use the app.
- AC1 Given valid name (1–100 chars), email and password (policy in Q-09), when I submit, then an account with role `staff` is created and I'm signed in. If email confirmation is enabled (Q-09), I'm told to confirm instead.
- AC2 Given an email that's already registered, when I submit, then I see a non-revealing error (`409` with a generic message, see SECURITY §2.4) and nothing is created.
- AC3 Given invalid input, then inline field errors appear and no request is sent. The server still rejects it with `400`.

**US-A2 Login.** As a user, I want to log in with my email and password.
- AC1 With valid credentials, I land on the Rooms tab. The tokens are stored in SecureStore only.
- AC2 With invalid credentials, I see "Invalid email or password" (generic).
- AC3 After repeated failures, the API answers `429` and the app shows a wait message.

**US-A3 Forgot password.** As a user, I want a reset email so that I can regain access.
- AC1 Submitting any syntactically valid email always shows "If an account exists, we sent a reset link" (no enumeration).
- AC2 The email link opens a page where I set a new password (destination in Q-06), and I can then log in with it.

**US-A4 Session expiry.** As a user, my session ends safely when it expires.
- AC1 When the session can no longer be renewed (behaviour in Q-05), the app clears its tokens, routes to Login and explains why.
- AC2 **Queued offline scans are kept** across the auto-logout and sync after the same user logs in again.

### Epic B — Today's Rooms (staff)
**US-B1 See today's rooms.** As staff, I want to see the rooms assigned to me today with their time windows and statuses.
- AC1 The list shows one row per scheduled occurrence today: room name, floor, window `HH:mm–HH:mm`, and status `due | done | overdue`.
- AC2 Status rules (DATABASE §6): `done` if a valid scan of that room falls inside the window. `overdue` if the window has ended without one. Otherwise `due`.
- AC3 A search by room name filters the list as I type, case-insensitive.
- AC4 Floor tabs (All plus each floor present) and status tabs (All · Due · Done · Overdue) can be combined with the search.
- AC5 Pull-to-refresh refetches. Skeletons show on first load. An empty state shows when nothing is assigned today, and a different one when the filters match nothing.
- AC6 A scan that's queued offline shows its room as **"pending sync"** (badge), not `done`, until the server confirms it.

### Epic C — Scan (staff)
**US-C1 Scan a room's QR.** As staff, I want to scan the room's QR on entry to record a cleaning.
- AC1 The Scan tab opens the camera (`expo-camera`). On first use it asks for permission. If permission is denied, it explains why and links to Settings.
- AC2 On a successful online scan, I go to the checklist/photo step, then a confirmation screen with the room, time and status.
- AC3 An unknown or inactive QR shows "This QR code isn't valid" and records nothing.
- AC4 There's **no button anywhere** that marks a room done without scanning (FR-MS-03).
- AC5 The same QR detected repeatedly within a short interval is ignored on the client (Q-15), so there are no accidental double records.

**US-C2 Checklist & photo (optional).**
- AC1 I can tick checklist items (source of the items in Q-12) and/or take one photo, or skip both.
- AC2 The photo is compressed on the device before upload (max size in Q-13). The upload shows progress. A failure can be retried without re-scanning.
- AC3 Photos are never publicly accessible. Admins view them through signed URLs only.

### Epic D — Offline buffer (staff)
**US-D1 Scan offline.** As staff in a room without signal, I want my scan saved and synced later.
- AC1 With no connectivity, a scan is stored locally with `scan_id` (UUID v4), `scanned_at` (device time) and the QR token, and the confirmation screen says "Saved — will sync when online".
- AC2 Queued items show a **pending sync** badge in the Rooms list, in History, and as a count on the tab.
- AC3 When connectivity returns, or the app comes to the foreground, the queue syncs automatically with no user action.
- AC4 Retrying any number of times (crash, timeout, double trigger) never creates more than one scan per `scan_id` (the server answers `duplicate` with the existing scan).
- AC5 Items the server rejects permanently (for example an invalid token) are marked **rejected** with a reason, kept visible, and never retried in a loop.
- AC6 The queue survives an app kill or restart.

### Epic E — History & Profile (staff)
**US-E1 History.** As staff, I want to see my past scans.
- AC1 A paginated list (infinite scroll) of my scans, newest first, showing room, floor, time, a checklist summary and a photo indicator, with queued items on top marked "pending sync".
- AC2 Loading, error (with retry) and empty states.

**US-E2 Profile.** As staff, I see my name, email and role, and I can log out.
- AC1 Logging out with pending queue items warns me that they stay on the device and will sync when I log in again (Q-05).

### Epic F — Admin dashboard
**US-F1 Admin login.** Only admins can enter.
- AC1 A non-admin who logs in is immediately signed out with "This dashboard is for administrators only".

**US-F2 KPIs.** As admin, I see cleanings today, overdue/missed rooms, and staff on duty (definitions in Q-17), with skeletons while loading.

**US-F3 Rooms & QR.** As admin, I create and edit rooms (name, floor, active), regenerate a room's QR, and print it.
- AC1 Creating a room generates a unique, unguessable QR token (SECURITY §5).
- AC2 Regenerating asks for confirmation, warns that printed codes stop working, and retires the old token: scans made after the rotation with it are rejected, while offline scans made before the rotation are still accepted when they sync (Q-11b, D-15).
- AC3 Print shows a printable sheet: the QR plus room name and floor, sized for A4 (single room, and "print all", Q-18).
- AC4 Every action shows a success or error toast.

**US-F4 Schedules & assignment.** As admin, I add a schedule to a room (frequency, window, assigned staff), edit it, or deactivate it.
- AC1 Validation: `window_end > window_start` (Q-10), the assigned user must have role `staff`, and frequency is valid (Q-10).
- AC2 Deactivating stops future occurrences but keeps the history.

**US-F5 Proof trail.** As admin, I filter the audit log and scans by room, staff and period, view the overdue/missed view, and export proof per room and period as CSV or PDF.
- AC1 The filters combine. The results are paginated.
- AC2 The export downloads a file named `proof_<room>_<from>_<to>.<csv|pdf>`, containing every scan in the period plus the missed occurrences and the chain verification status (EXPORT format in API §7.4).
- AC3 "Verify chain" calls `/audit/verify` and shows either valid (entries checked, head hash) or broken at entry N.

### Epic G — Bonus
- **US-G1 Live feed:** new scans appear on the dashboard within ~2 s without a refresh (Supabase Realtime).
- **US-G2 Overdue push:** when an occurrence becomes overdue, the assigned staff member gets one push notification (no repeats).
- **US-G3 Theme:** light and dark themes on both clients, following the system setting by default.

## 5. Business rules (each sourced)
| ID | Rule | Source |
|---|---|---|
| BR-01 | A cleaning is recorded only through a QR scan | SPEC |
| BR-02 | `scan_id` is generated by the client and is globally unique. A resubmission returns the existing scan | SPEC |
| BR-03 | Only admins see or manage QR tokens, rooms, schedules, all scans, reports and audit | SPEC |
| BR-04 | The audit log is append-only and hash-chained | SPEC |
| BR-05 | Statuses: due / done / overdue (today); "missed" = a past occurrence with no valid scan | SPEC terms. Definitions PROPOSED (Q-16) |
| BR-06 | A scan is accepted only for an active room whose token matches, by a user assigned to that room | PROPOSED (Q-11) |
| BR-07 | A scan counts toward an occurrence only if `scanned_at` is inside the window | PROPOSED (Q-16) |
| BR-08 | Self-registration always creates role `staff` | PROPOSED (Q-07) |

## 6. Data (spec-defined, extensions flagged)
See `DATABASE_DESIGN.md`. Proposed extra columns or tables (each needs approval): `cleaning_schedules.is_active` (derived), `days_of_week`, `created_at/updated_at`, `audit_log.payload`, `push_tokens` (bonus).

## 7. Non-functional requirements
See `REQUIREMENTS.md` §3. The UI polish is a **prerequisite** (NFR-01). Every screen has loading, error and empty states (NFR-03).

## 8. Success metrics (from the evaluation criteria)
All SPEC features demoable end-to-end (35%) · strict TypeScript, lint and tests green (30%) · polished UI (20%) · security checklist passes (10%) · ≥ 1 bonus (+5%).

## 9. Assumptions (until confirmed)
A1 Single facility in a single time zone (Africa/Cairo) · A2 English UI · A3 One staff member per schedule (the spec column `assigned_to` is singular) · A4 Admins are created by seed or SQL, never through the app.

## 10. Open questions
All are in `OPEN_QUESTIONS.md`. Q-01 to Q-05 block the start of implementation.
