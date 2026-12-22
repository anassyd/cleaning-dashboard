# API Specification — `/backend` (Fastify)

**Status:** Implemented in P2 (2026-12-20). All 18 spec routes and the 6 approved extras (D-10) are live in `backend/src/modules/`. Differences found during implementation are listed in §9. · **Base URL:** `http://<host>:3000`
Routes are exactly as listed in the spec [P2–P3]. There's no prefix and no versioning (Q-23 proposes an optional `/v1` prefix, default **no**). Routes marked *(proposed)* aren't in the spec and need approval (Q-08).

## 1. Conventions
- JSON (`application/json; charset=utf-8`), camelCase fields. All timestamps are ISO-8601 UTC (`2026-12-24T08:15:00.000Z`). Times of day are `"HH:mm"`, dates are `"YYYY-MM-DD"` in the facility time zone (Q-10d).
- **Validation:** every route declares Zod schemas for `params`, `querystring`, `body` and `response` (`fastify-type-provider-zod` or equivalent, Q-02). Unknown body keys are rejected (`.strict()`).
- **Auth:** `Authorization: Bearer <Supabase access token>`. Verified against the project JWKS (or the JWT secret on legacy projects, SECURITY §2.2). The role comes from the `app_role` claim.
- **Pagination** (lists): `?page=1&pageSize=20` (max 100) →
  ```json
  { "items": [ ... ], "page": 1, "pageSize": 20, "total": 134 }
  ```
- **Success bodies** return the resource directly (`{ ...room }`) or the list shape above. No `{data}` wrapper: the spec only defines the error shape, and plain bodies keep the clients simple (Q-22).

### 1.1 Error format (SPEC [P3])
```json
{ "statusCode": 409, "error": "Conflict", "message": "scan_id already used for a different scan", "code": "SCAN_ID_CONFLICT" }
```
`statusCode`, `error` (the HTTP reason phrase) and `message` are **always** present, exactly as the spec says. `code` (a machine-readable constant) and `details` (`[{ path, message }]` for validation) are **proposed optional extensions** (Q-22). Without `code`, the mobile app can't reliably tell retryable sync failures from permanent ones.

| Status | When |
|---|---|
| 400 `VALIDATION_FAILED` | Zod validation failed (`details` lists the fields) |
| 400 `ASSIGNEE_NOT_STAFF` | the schedule's `assignedTo` isn't a staff profile |
| 401 `AUTH_REQUIRED` / `AUTH_TOKEN_INVALID` | missing, invalid or expired token |
| 401 `INVALID_CREDENTIALS` | login failed (generic, no hint which field) |
| 409 `EMAIL_UNAVAILABLE` | registration with an email that can't be used (generic message, no enumeration) |
| 403 `FORBIDDEN` | wrong role |
| 403 `ROOM_NOT_ASSIGNED` | staff scanned a room they aren't assigned to (Q-11) |
| 404 `NOT_FOUND` | resource missing or not visible to the caller |
| 409 `SCAN_ID_CONFLICT` | `scanId` exists with a different owner or room |
| 409 `ROOM_NAME_TAKEN` | duplicate room name on the same floor (Q-10b) |
| 409 `ROOM_INACTIVE` | a schedule was added to an inactive room (added in P2, D-33) |
| 409 `PHOTO_ALREADY_ATTACHED` | the photo already exists (Q-14) |
| 413 `PAYLOAD_TOO_LARGE` | photo > limit |
| 415 `UNSUPPORTED_MEDIA_TYPE` | photo isn't JPEG/PNG/WebP (checked by magic bytes) |
| 422 `QR_TOKEN_INVALID` | unknown token, or the room is inactive (same code on purpose, so the API doesn't reveal which) |
| 422 `SCANNED_AT_OUT_OF_RANGE` | `scannedAt` > now + 5 min, or older than the accepted age (Q-16b) |
| 429 `RATE_LIMITED` | rate limit hit |
| 500 `INTERNAL_ERROR` | unexpected. Generic message, details only in the server logs |
| 503 `SERVICE_UNAVAILABLE` | Supabase (database, Auth or Storage) didn't answer within `DB_TIMEOUT_MS`, refused the connection, or reported the database unreachable. Safe to retry; scans are idempotent (D-38) |

## 2. Shared schemas (Zod, would live in `shared/` per Q-03)

```ts
Role            = z.enum(['staff','admin'])
ScanStatus      = z.enum(['due','done','overdue'])
Frequency       = z.enum(['daily','weekly'])                      // Q-10
TimeHHmm        = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
Profile         = { id: uuid, email: string, name: string, role: Role, createdAt: datetime }
Room            = { id: uuid, name: string, floor: number, isActive: boolean, createdAt, updatedAt }
RoomPriority    = z.enum(['high','medium','low'])                 // D-44: display label only
RoomAdmin       = Room & { qrToken: string, qrPayload: string, schedulesCount: number,
                           priority: RoomPriority,                 // D-44
                           photoUrl: string | null /* D-44: signed URL of the room photo, short TTL; never the raw path */ }
Schedule        = { id: uuid, roomId: uuid, assignedTo: { id, name }, frequency: Frequency,
                    daysOfWeek: number[] | null /* ISO 1=Mon..7=Sun, required if weekly */,
                    windowStart: TimeHHmm, windowEnd: TimeHHmm, isActive: boolean, createdAt, updatedAt }
ChecklistItem   = { key: string(1..50), label: string(1..100), checked: boolean }   // Q-12
Scan            = { id: uuid /* = client scanId */, room: { id, name, floor }, user: { id, name },
                    scannedAt: datetime, syncedAt: datetime, clockSuspicious: boolean /* D-17 */,
                    checklist: ChecklistItem[] | null /* snapshot at scan time, D-16 */,
                    photoUrl: string | null /* signed URL, short TTL; never the raw path */,
                    withinWindow: boolean }
```

## 3. Auth

### POST `/auth/register` — public, rate-limited
Body: `{ name: string(1..100, trimmed), email: email (lowercased), password: string(8..72) }` (policy in Q-09)
- 201 → `{ user: Profile, session: Session | null, emailConfirmationRequired: boolean }`
- 400 · 409 (`EMAIL_UNAVAILABLE`, generic message) · 429
Implementation: `supabase.auth.signUp({ email, password, options: { data: { name } } })`. The `handle_new_user` trigger creates the profile with role `staff`. The client can't set the role.

### POST `/auth/login` — public, rate-limited (5/min/IP+email)
Body: `{ email, password }`
- 200 → `Session`:
  ```json
  { "accessToken": "eyJ...", "refreshToken": "v1.Mr...", "expiresAt": 1766570400, "tokenType": "bearer", "user": { "id": "…", "email": "…", "name": "…", "role": "staff" } }
  ```
- 401 `INVALID_CREDENTIALS` (generic) · 429
Implementation: `supabase.auth.signInWithPassword`.

### POST `/auth/forgot-password` — public, rate-limited (3/min/IP)
Body: `{ email }` → **202** `{ message: "If an account exists for this email, a reset link has been sent." }`. The response is always the same.
Implementation: `supabase.auth.resetPasswordForEmail(email, { redirectTo: PASSWORD_RESET_REDIRECT_URL })` (destination in Q-06).

### GET `/auth/me` — authenticated
200 → `Profile` · 401

### POST `/auth/refresh` *(proposed, Q-05/Q-08)* — public
Body `{ refreshToken }` → 200 `Session` · 401 `AUTH_TOKEN_INVALID`. Refresh-token rotation and reuse detection are Supabase Auth behaviour and settings; the backend does not implement its own refresh-token storage (D-05).

### POST `/auth/logout` *(proposed)* — authenticated
204. Revokes the session server-side (`supabase.auth.admin.signOut(accessToken)`, verify the scope semantics at implementation time).

## 4. Rooms & Schedules

### GET `/rooms/my` — staff
Query: `date?` (YYYY-MM-DD, default today in the facility time zone; must be within ±1 day of today, Q-19), `floor?`, `status?`, `search?`. Filtering can also be done client-side.
200 →
```json
{
  "date": "2026-12-24",
  "timezone": "Africa/Cairo",
  "checklistTemplate": [ { "key": "floor_mopped", "label": "Floor mopped" } ],   // Q-12 / D-16: configured in app_settings, defaults not confirmed
  "items": [
    {
      "scheduleId": "…",
      "room": { "id": "…", "name": "Room 101", "floor": 1,
                "priority": "high",           // D-44: high | medium | low (display only)
                "photoUrl": "https://…/storage/v1/object/sign/room-photos/…?token=…" },   // D-44: signed URL or null
      "windowStart": "08:00", "windowEnd": "09:00",
      "status": "overdue",
      "completedScan": null,
      "qrTokenHash": "9f86d08…"      // sha256(qr_token) hex — offline room recognition; token itself never sent
    }
  ]
}
```
One item per **schedule occurrence** for that date (a room with two windows appears twice). Source: the `get_my_rooms(date)` RPC.
D-51: each item also carries `checklistVersion` and `checklistTemplate`: the room's **effective** checklist (its own latest template, else the global one) and the template id to send with a scan of that room. The top-level `checklistVersion` / `checklistTemplate` stay the **global** template (older clients). Per-item fields are optional in the Zod type so a list cached before D-51 still parses.
D-44: `room.priority` and `room.photoUrl` are always sent. The photo URL is signed with the staff member's JWT (the bucket policy allows only rooms with an active schedule assigned to them). In the shared Zod type they are optional so a rooms list cached before D-44 still parses.

### GET `/rooms` — admin
Query: `page, pageSize, search?, floor?, includeInactive? (default false)` → 200 `Paginated<RoomAdmin>`

### GET `/rooms/:id` *(proposed)* — admin
200 → `RoomAdmin & { schedules: Schedule[] }` · 404

### POST `/rooms` — admin
Body `{ name: string(1..100), floor: int(-5..200), isActive?: boolean = true, priority?: RoomPriority = 'medium' }` → 201 `RoomAdmin` (the QR token is generated server-side, SECURITY §5) · 400 · 409 `ROOM_NAME_TAKEN`

### PATCH `/rooms/:id` — admin
Body (at least 1 key): `{ name?, floor?, isActive?, priority?: RoomPriority, regenerateQr?: true }` → 200 `RoomAdmin` · 404 · 409
`regenerateQr: true` replaces `qr_token` atomically and writes the audit entry `qr_regenerated` (Q-27b).

A priority change is audited as `room_updated` (the payload carries `priority`). Priority changes no business rule (D-44).

### POST `/rooms/:id/photo` — admin *(D-44)*
`multipart/form-data`, exactly one file in the field `photo`, ≤ 5 MB, JPEG/PNG/WebP checked by magic bytes.
Stored in the **private** bucket `room-photos` at `{roomId}/{random uuid}.<ext>` with the caller's JWT, then linked by `rpc set_room_photo` (audit `room_updated` with `photo_change: "set"`). A replaced photo's object is deleted.
→ 200 `RoomAdmin` (with a fresh signed `photoUrl`) · 400 (missing/other field, empty file, bad id) · 401 · 403 (staff) · 404 (unknown room) · 413 `PAYLOAD_TOO_LARGE` · 415 `UNSUPPORTED_MEDIA_TYPE` (also for a non-multipart body)

### DELETE `/rooms/:id/photo` — admin *(D-44)*
Unlinks the photo (`rpc set_room_photo` with no path, audit `room_updated` with `photo_change: "removed"`) and deletes the object. Idempotent: a room without a photo returns 200 unchanged.
→ 200 `RoomAdmin` (`photoUrl: null`) · 400 (bad id) · 401 · 403 (staff) · 404 (unknown room)

### GET `/rooms/:id/checklist` — admin *(D-51)*
→ 200 `{ items: [{ key, label }], version, templateVersion, isCustom }`. `version` is the per-room revision (or the global revision when `isCustom` is false); `templateVersion` is the template's unique id that scans reference in `checklistVersion`. · 400 (bad id) · 401 · 403 (staff) · 404 (unknown room)

### PUT `/rooms/:id/checklist` — admin *(D-51)*
Body (strict): `{ items: [{ label }] }`, 0–20 items, labels trimmed 1–100 chars. Publishes a new immutable version (`rpc publish_room_checklist`, audit `checklist_published`); keys are generated (`item_1`…). An **empty array resets** the room to the global template (a reset marker version; a no-op if the room already uses the default).
→ 200 same shape as GET · 400 · 401 · 403 · 404

### POST `/rooms/:id/schedules` — admin
Body:
```json
{ "assignedTo": "uuid", "frequency": "weekly", "daysOfWeek": [1,3,5], "windowStart": "08:00", "windowEnd": "09:00" }
```
Rules: `windowEnd > windowStart` (Q-10c). `daysOfWeek` is required, non-empty and unique when `weekly`, and must be null when `daily`. `assignedTo` must be a `staff` profile (otherwise 400 `ASSIGNEE_NOT_STAFF`). The room must be active.
→ 201 `Schedule` · 400 · 404 (room)

### PATCH `/schedules/:id` — admin
Body (at least 1 key): `{ assignedTo?, frequency?, daysOfWeek?, windowStart?, windowEnd?, isActive? }` → 200 `Schedule` · 404
Changing the assignee, frequency, days or window **replaces** the schedule (D-12): the old one is deactivated and a new one is created in one transaction (`replace_schedule`). The response is the schedule now in force, **with its new id**. A change of `isActive` alone updates in place and keeps the id. Switching to `daily` clears `daysOfWeek` unless it is sent.

### GET `/staff` — admin
Query `search?`, `includeInactive?` (`true`/`false`, default `false`) → 200 `{ items: { id, name, email, isActive }[] }` (role=staff only; inactive members only with `includeInactive=true`)

### POST `/staff` — admin (D-50)
Body `{ name, email, password }` (password policy D-09; strict body, the role is never accepted) → 201 `{ id, name, email, isActive: true }` · 400 · 409 `USER_EMAIL_TAKEN` · 503 `STAFF_ADMIN_UNAVAILABLE` (no `SUPABASE_SERVICE_ROLE_KEY`)
Creates a confirmed Supabase Auth user; `handle_new_user` makes it `staff`. Audit: `staff_created` (actor = the admin).

### PATCH `/staff/:id` — admin (D-50)
Body (at least 1 key) `{ name?, isActive? }` → 200 staff item · 400 · 403 `FORBIDDEN` (the caller themself or an admin) · 404 · 503 `STAFF_ADMIN_UNAVAILABLE`
`isActive: false` sets `profiles.is_active = false`, deactivates the member's active schedules (each audited as `schedule_updated`), and bans the Auth user (no sign-in or refresh; an already-issued access token lives until it expires, ≤ 1 h). `isActive: true` un-bans and reactivates the profile; schedules are **not** restored (the admin re-assigns rooms). Audit: `staff_updated`. Inactive staff can't be assigned to a schedule (`ASSIGNEE_NOT_STAFF`).

## 5. Scans

### POST `/scans` — staff · **idempotent on `scanId`**
Body:
```json
{ "scanId": "4b6f…(uuid v4)", "qrToken": "…", "scannedAt": "2026-12-24T08:12:03.120Z",
  "clientClockOffsetMs": -4200,
  "checklist": [ { "key": "floor_mopped", "label": "Floor mopped", "checked": true } ] }
```
Validation: `scanId` uuid · `qrToken` string(20..128) · `scannedAt` datetime with offset · `clientClockOffsetMs` optional integer, ±86 400 000 (device clock minus server clock at the last online response; used only to set `clockSuspicious`, D-17) · `checklist` optional, ≤ 20 items · `checklistVersion` optional integer: the template version shown when the scan was made (from `/rooms/my`). The checklist keys are checked against **that** version, never against the current template, so scans queued offline before a template change still sync (D-37). Without a version, a key must exist in some published version. The response `Scan` includes `checklistVersion`.
Responses:
- **201** `{ "result": "created", "scan": Scan }`: newly recorded (+ audit entry)
- **200** `{ "result": "duplicate", "scan": Scan }`: the `scanId` already exists for the same user, and the token doesn't resolve to a *different* room. The existing scan is returned unchanged, even if the new body's checklist differs (the first write wins). This is checked **before** token validation, so retrying a scan that was already recorded still succeeds after a QR regeneration
- 403 `ROOM_NOT_ASSIGNED` · 409 `SCAN_ID_CONFLICT` · 422 `QR_TOKEN_INVALID` / `SCANNED_AT_OUT_OF_RANGE`
Implementation: the `record_scan` RPC, called with the user's JWT (atomic, DATABASE §5.2).

### POST `/scans/sync` — staff · batch, idempotent
Body: `{ "scans": [ <same item as POST /scans> ] }`. 1..100 items, processed in `scannedAt` order. Duplicate `scanId`s within one batch are de-duplicated (first wins).
**200** (always, even if some items fail):
```json
{
  "results": [
    { "scanId": "…", "result": "created",   "scan": { … } },
    { "scanId": "…", "result": "duplicate", "scan": { … } },
    { "scanId": "…", "result": "rejected",  "error": { "statusCode": 422, "error": "Unprocessable Entity", "message": "Invalid QR code", "code": "QR_TOKEN_INVALID" } }
  ],
  "serverTime": "2026-12-24T09:00:00.000Z"
}
```
Each item is its own atomic unit (the `sync_scans` RPC uses a sub-transaction per item), so one bad item never blocks the others. A whole-request failure (401, 400 on the envelope, 5xx) means **nothing in the response should be trusted**. The client retries the whole batch, which is safe because of idempotency.

### POST `/scans/:id/photo` — staff (owner only)
`multipart/form-data`, field `photo`. One file, ≤ 5 MB (Q-13), JPEG/PNG/WebP checked by magic bytes.
→ 200 `Scan` (with a fresh signed `photoUrl`) · 404 (not found or not the owner) · 409 `PHOTO_ALREADY_ATTACHED` (Q-14) · 413 · 415
Server: uploads to the private bucket `scan-photos` at path `{userId}/{scanId}.{ext}` (re-encoding or stripping EXIF, Q-13b), then the `attach_scan_photo` RPC (sets `photo_url` = the storage path, plus the audit entry `photo_attached`). If the RPC fails after the upload, the object is deleted (compensation).

### GET `/scans/my` — staff
Query: `page, pageSize, from?, to?` → 200 `Paginated<Scan>`, newest first (`scanned_at desc, id desc`).

### GET `/scans` — admin
Query: `page, pageSize, roomId?, userId?, from?, to?` (period on `scanned_at`, inclusive dates in the facility time zone) → 200 `Paginated<Scan>`

## 6. Reports & Audit (admin)

### GET `/reports/overdue`
Query: `from` (date, required), `to` (date, required, ≤ 93 days range), `roomId?`, `userId?`, `status?` (`overdue|missed`), `page, pageSize`
200 → `Paginated<Occurrence>`:
```json
{ "date": "2026-12-23", "schedule": { "id": "…", "windowStart": "08:00", "windowEnd": "09:00", "frequency": "daily" },
  "room": { "id": "…", "name": "Room 105", "floor": 1 }, "assignedTo": { "id": "…", "name": "Sara A." },
  "status": "missed", "lateScan": { "id": "…", "scannedAt": "…" } }
```
`overdue` = today and the window has ended without a valid scan. `missed` = a past date without a valid scan. `lateScan` = a scan of the room that day outside the window, if any (Q-16).

### GET `/reports/proof`
Query: `roomId` (required), `from`, `to` (dates, required, ≤ 93 days), `format` = `csv|pdf` (required)
200 with `Content-Type: text/csv; charset=utf-8` or `application/pdf`, and `Content-Disposition: attachment; filename="proof_room-101_2026-12-17_2026-12-24.csv"`.
**CSV columns:** `scan_id, room, floor, staff_name, staff_email, scanned_at_utc, scanned_at_local, synced_at_utc, within_window, checklist_completed, checklist_total, photo (yes/no), audit_entry_id, audit_hash`, then a section of missed occurrences (`date, window, assigned_staff, status`). CSV-injection safe (SECURITY §9).
**PDF:** a header (room, floor, period, generated-at, generated-by), a summary (scheduled / done / missed), a scans table, a missed table, a footer with the chain verification result and the head hash. Photos in the PDF: Q-18b (default: "Photo: yes" plus the scan id, no embedded images).
Library: PDFKit or similar (Q-02).

### GET `/reports/summary` *(proposed)*
Query `date?` → 200 `{ date, cleaningsToday, scheduledToday, overdueRooms, missedRooms, staffOnDuty }` (definitions in Q-17)

### GET `/audit` *(proposed)*
Query: `page, pageSize, roomId?, userId?, from?, to?, action?` → 200 `Paginated<{ id, action, actor: {id,name}, scanId, room?: {id,name}, createdAt, prevHash, hash }>`

### GET `/audit/verify`
200 →
```json
{ "valid": true, "checkedEntries": 1245, "headId": 1245, "headHash": "a3f9…", "firstInvalidId": null, "reason": null, "verifiedAt": "…" }
```
If it's broken: `valid:false`, `firstInvalidId`, `reason` ∈ `SEQUENCE_GAP | PREV_HASH_MISMATCH | HASH_MISMATCH | SCAN_MISMATCH | SCAN_UNAUDITED`. Implemented by the `verify_audit_chain()` SQL function (AUDIT_LOG_DESIGN §5).

## 7. Operational
- `GET /health` *(proposed)*: `{ status: "ok", db: "ok" }`, public. Used by the README and the demo.
- CORS: an allow-list from `CORS_ORIGINS` (the dashboard origin). The mobile app isn't subject to CORS.
- Rate limits (`@fastify/rate-limit`): global 120 req/min per user or IP. Login 5/min. Register 5/min. Forgot-password 3/min. Sync 30/min.
- Body limit: 1 MB JSON. Photo route 5 MB.
- OpenAPI: `@fastify/swagger` generated from the Zod schemas at `/docs`, enabled in dev only (Q-02, a nice extra for the "code quality" grade).

## 8. Route → table/function map
| Route | DB access (as the caller unless noted) |
|---|---|
| /auth/* | Supabase Auth API. Register goes through the `handle_new_user` trigger |
| GET /rooms/my | `rpc get_my_rooms(p_date)` |
| GET/POST/PATCH /rooms | `rooms` (admin RLS) + `rpc regenerate_room_qr`; room photo URLs signed by the API (bucket `room-photos`) |
| GET/PUT /rooms/:id/checklist | `rpc get_room_checklist`, `rpc publish_room_checklist` (D-51) |
| POST/DELETE /rooms/:id/photo | Storage `room-photos` (user JWT, storage RLS: admin) + `rpc set_room_photo` |
| schedules | `cleaning_schedules` (admin RLS) |
| POST /scans, /scans/sync | `rpc record_scan`, `rpc sync_scans` |
| POST /scans/:id/photo | Storage (user JWT, storage RLS) + `rpc attach_scan_photo` |
| GET /scans/my, /scans | `rpc list_scans` (staff: own only; admin: all), photo URLs signed by the API |
| /reports/overdue, /summary, /proof | `rpc schedule_occurrences(p_from, p_to, …)`, plus `list_scans` and `list_staff` for the proof |
| /audit, /audit/verify | `rpc list_audit`, `rpc verify_audit_chain()` |
| GET /staff | `rpc list_staff` (admin only; emails come from `auth.users`) |
| POST /staff | Auth admin `createUser` (service role, D-50) + `rpc record_staff_created` (caller JWT) |
| PATCH /staff/:id | `rpc update_staff` (caller JWT) + Auth admin `updateUserById` ban/unban (service role, D-50) |
| checklist key check | `rpc get_checklist_template` |

## 9. Implementation notes (P2, as built)
| Topic | As built | Why |
|---|---|---|
| Scan reads | `get_scan`, `get_scans` and `list_scans` SQL functions return the API shape. Staff see only their own scans | Staff can't read `rooms` under RLS, but the Scan shape needs the room name and `withinWindow` (D-33) |
| `withinWindow` | A schedule of the room applied that day, the local time was inside its window, and the schedule was in force at the scan time | Same rules as the occurrences (DATABASE §6) |
| Photo upload | Type from magic bytes, 5 MB multipart limit. Upload with the caller's JWT, then `attach_scan_photo`. If linking fails, the object is removed (compensation, using the narrow delete policy D-34). An object left by an interrupted earlier attempt is linked instead of failing | Storage has no transactions with Postgres |
| Sync item errors | Domain errors come back per item with `statusCode`, `error`, `message`, `code`. A checklist with unknown keys is rejected per item (`VALIDATION_FAILED`) and not sent to the database | One bad item never blocks the others (G5) |
| `/rooms/:id` | Returns every schedule of the room, active first, including replaced (inactive) versions | The admin can see the history created by D-12 |
| `/health` | 200 `{ status: "ok", db: "ok" }`, or 503 with `status: "error"` when the database API doesn't answer | Monitoring needs a failing status |
| Proof CSV | After the missed section, an `audit_chain` section: valid, checked entries, head id, head hash, verified at, generated at/by, period | Export anchoring (AUDIT §7) |
| OpenAPI | Not served. `@fastify/swagger` is installed only as a required peer of the Zod type provider | Optional extra, deferred (D-36) |
| Logout | Revokes the session through Supabase Auth with the caller's own JWT. The access token stays valid until it expires (stateless JWT, max 1 h) | No service role in the API (D-35) |
| Checklist versions | `/rooms/my` returns `checklistVersion`. Scans carry and store it. Templates are immutable and published as new versions | D-37 (Q-37) |
| Supabase outage | Time limit per call (`DB_TIMEOUT_MS`), 503 `SERVICE_UNAVAILABLE`, no automatic retries | D-38 (Q-38) |
