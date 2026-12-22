# User Roles & Permissions

Status: Draft. The spec defines exactly **two roles**: cleaning staff and admin [P3]. No other roles are introduced.

## 1. Roles
| Role key | Name | Created by | Clients |
|---|---|---|---|
| `staff` | Cleaning staff | Self-registration in the mobile app (`POST /auth/register`) | Mobile |
| `admin` | Administrator | Seed script or SQL by an operator (Q-07). **Never** through public registration | Dashboard (mobile login allowed? Q-26) |
| (anonymous) | Not signed in | — | Login, register and forgot-password only |

The role is stored in `public.profiles.role` (enum `app_role`) and copied into the access token as the custom claim **`app_role`** by the Supabase Custom Access Token Hook. Supabase's own `role` claim (`authenticated`) is left untouched. A role change takes effect at the user's next token refresh, at most one access-token lifetime later (SECURITY §2.3).

## 2. Permission matrix — API

| Endpoint | anon | staff | admin | Extra rule |
|---|---|---|---|---|
| POST /auth/register | ✅ | — | — | always creates `staff` |
| POST /auth/login | ✅ | — | — | rate-limited |
| POST /auth/forgot-password | ✅ | — | — | rate-limited, constant response |
| POST /auth/refresh *(proposed)* | ✅ (with a refresh token) | | | |
| POST /auth/logout *(proposed)* | | ✅ | ✅ | |
| GET /auth/me | | ✅ | ✅ | own profile only |
| GET /rooms/my | | ✅ | ❌ 403 (Q-26) | only rooms with an active schedule assigned to the caller. **No `qr_token`** |
| GET /rooms | | ❌ | ✅ | includes `qr_token` |
| GET /rooms/:id *(proposed)* | | ❌ | ✅ | |
| POST /rooms | | ❌ | ✅ | |
| PATCH /rooms/:id | | ❌ | ✅ | |
| POST /rooms/:id/schedules | | ❌ | ✅ | the assignee must be `staff` |
| PATCH /schedules/:id | | ❌ | ✅ | |
| GET /staff *(proposed)* | | ❌ | ✅ | |
| POST /scans | | ✅ | ❌ (Q-26) | `user_id` = caller (taken from the JWT, never from the body). Must be assigned to the room (Q-11) |
| POST /scans/sync | | ✅ | ❌ (Q-26) | same rules, per item |
| POST /scans/:id/photo | | ✅ | ❌ | only the scan's owner |
| GET /scans/my | | ✅ | ❌ | own scans only |
| GET /scans | | ❌ | ✅ | |
| GET /reports/overdue | | ❌ | ✅ | |
| GET /reports/proof | | ❌ | ✅ | |
| GET /reports/summary *(proposed)* | | ❌ | ✅ | |
| GET /audit *(proposed)* | | ❌ | ✅ | |
| GET /audit/verify | | ❌ | ✅ | |

Responses: missing or invalid token → `401`. Wrong role → `403`. A resource owned by someone else (for example another user's scan photo) → `404` (no existence leak).

## 3. Permission matrix — Database (RLS, enforced even if the API is bypassed)

| Table / object | staff (`authenticated`, app_role=staff) | admin (app_role=admin) | anon |
|---|---|---|---|
| `profiles` | SELECT own row. UPDATE own `name` only (a trigger blocks `role` changes) | SELECT all. UPDATE all (including role) | none |
| `rooms` | **no direct access** (no `qr_token` leak). Rooms are read through the `get_my_rooms()` SECURITY DEFINER function | ALL | none |
| `cleaning_schedules` | SELECT rows where `assigned_to = auth.uid()` | ALL | none |
| `scans` | SELECT own. **No direct INSERT/UPDATE/DELETE**: writes only through `record_scan` / `sync_scans` / `attach_scan_photo` | SELECT all. No UPDATE/DELETE (proof integrity) | none |
| `audit_log` | none | SELECT only | none |
| UPDATE/DELETE/TRUNCATE on `audit_log` | blocked for application roles (REVOKE + trigger). The table owner / superuser is not covered (AUDIT §7) | blocked | blocked |
| `storage.objects` bucket `scan-photos` | INSERT and SELECT only under the `{auth.uid()}/` prefix | SELECT all | none |
| Realtime `scans` changes | own rows (RLS) | all rows | none |

Policy SQL sketches are in `DATABASE_DESIGN.md` §7.

## 4. Client-side behaviour
- **Mobile:** if `/auth/me` returns `admin` and Q-26 = "staff only", show "Admins use the web dashboard" and sign out.
- **Dashboard:** after sign-in, read the `app_role` claim (and confirm through `/auth/me`). If it isn't `admin`, sign out with "This dashboard is for administrators only".
- Client checks only shape the UI. **The server and RLS always enforce.**

## 5. Role lifecycle
| Event | Effect |
|---|---|
| Register | `auth.users` row → `handle_new_user` trigger inserts `profiles(id, name, role='staff')` |
| Promote or demote | An admin updates `profiles.role` (the UI for this isn't in the spec. Done through SQL or seed, Q-07). It takes effect at the next token refresh |
| Deactivate staff | **Not specified.** Proposal: there's no deactivation in scope. Removing a staff member's schedules removes their rooms (Q-25) |
