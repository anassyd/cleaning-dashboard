# Database Design — Supabase PostgreSQL

**Status:** Draft. The SQL below is **illustrative design, not a migration** (migrations are explicitly out of scope until approval).
Spec tables [P3]: `profiles`, `rooms`, `cleaning_schedules`, `scans`, `audit_log`. Every column or object beyond the spec is marked **[EXT]** and listed in Q-10 / Q-27.
Supabase specifics: `auth.uid()`, `auth.jwt()`, extensions in schema `extensions` (`pgcrypto` for `digest`/`gen_random_bytes`), and SECURITY DEFINER functions with `set search_path = ''`.

## 1. ER diagram

```mermaid
erDiagram
  AUTH_USERS ||--|| PROFILES : "1:1 (id)"
  PROFILES ||--o{ CLEANING_SCHEDULES : "assigned_to"
  ROOMS ||--o{ CLEANING_SCHEDULES : "room_id"
  ROOMS ||--o{ SCANS : "room_id"
  ROOMS ||--o{ ROOM_QR_TOKENS : "token history [EXT D-15]"
  PROFILES ||--o{ SCANS : "user_id"
  SCANS ||--o{ AUDIT_LOG : "scan_id (nullable)"
  PROFILES ||--o{ AUDIT_LOG : "actor_id"
  PROFILES ||--o{ PUSH_TOKENS : "user_id [EXT bonus]"

  PROFILES { uuid id PK "= auth.users.id" text name app_role role timestamptz created_at "EXT" timestamptz updated_at "EXT" }
  ROOMS { uuid id PK text name smallint floor text qr_token UK boolean is_active timestamptz created_at "EXT" timestamptz updated_at "EXT" }
  CLEANING_SCHEDULES { uuid id PK uuid room_id FK uuid assigned_to FK schedule_frequency frequency smallint_arr days_of_week "EXT" time window_start time window_end boolean is_active "DERIVED" timestamptz created_at "EXT" timestamptz updated_at "EXT" }
  SCANS { uuid id PK "client scan_id" uuid room_id FK uuid user_id FK timestamptz scanned_at timestamptz synced_at int client_clock_offset_ms "EXT D-17" bool clock_suspicious "EXT D-17" jsonb checklist text photo_url "storage path" }
  ROOM_QR_TOKENS { text token PK uuid room_id FK timestamptz valid_from timestamptz valid_until "EXT D-15" }
  AUDIT_LOG { bigint id PK uuid scan_id FK uuid actor_id FK audit_action action jsonb payload "EXT" timestamptz created_at char64 prev_hash char64 hash UK }
  PUSH_TOKENS { uuid id PK uuid user_id FK text expo_push_token UK timestamptz created_at }
```

## 2. Types
```sql
create type public.app_role as enum ('staff', 'admin');
create type public.schedule_frequency as enum ('daily', 'weekly');          -- Q-10
create type public.audit_action as enum (
  'scan_created', 'photo_attached',                                          -- spec-implied (scan_id column)
  'room_created', 'room_updated', 'qr_regenerated',                         -- [EXT] Q-27b
  'schedule_created', 'schedule_updated'                                     -- [EXT] Q-27b
);
```

## 3. Tables

### 3.1 profiles
```sql
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 100),
  role        public.app_role not null default 'staff',
  created_at  timestamptz not null default now(),   -- [EXT]
  updated_at  timestamptz not null default now()    -- [EXT]
);
```
Email isn't duplicated here. It's read from `auth.users` through SECURITY DEFINER functions or the Auth admin API (admin-only listing).

### 3.2 rooms
```sql
create table public.rooms (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(btrim(name)) between 1 and 100),
  floor       smallint not null check (floor between -5 and 200),         -- type: Q-10b
  qr_token    text not null unique default public.generate_qr_token(),  -- the CURRENT token; history in room_qr_tokens (§3.2a)
  is_active   boolean not null default true,
  priority    text not null default 'medium' check (priority in ('high','medium','low')),   -- [EXT] D-44, display only
  photo_path  text null check (photo_path is null or char_length(photo_path) between 1 and 200),  -- [EXT] D-44, storage path in 'room-photos'; written only by set_room_photo
  created_at  timestamptz not null default now(),   -- [EXT]
  updated_at  timestamptz not null default now()    -- [EXT]
);
create unique index rooms_name_floor_uq on public.rooms (floor, lower(name));   -- [EXT] Q-10b
```
`generate_qr_token()` = `translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_')` → about 43 URL-safe chars, 256 bits of entropy. **QR payload** (Q-20): `cpm:v1:<qr_token>`. The prefix lets the app reject foreign QR codes and allows format versioning.

### 3.2a room_qr_tokens [EXT, D-15 / Q-11b]
Every token a room has ever had. Old tokens are **retired, not deleted**, so offline scans made before a rotation can still be validated (policy in OFFLINE §10).

```sql
create table public.room_qr_tokens (
  token       text primary key,                                   -- the QR token (same generator)
  room_id     uuid not null references public.rooms (id) on delete restrict,
  valid_from  timestamptz not null default now(),                 -- when it became the room's current token
  valid_until timestamptz null,                                   -- when it was retired; NULL = current
  constraint valid_interval check (valid_until is null or valid_until > valid_from)
);
create unique index room_qr_tokens_one_current_uq on public.room_qr_tokens (room_id) where valid_until is null;
```
- **Acceptance rule:** a scan is valid for a token iff `valid_from <= scanned_at < valid_until` (or `valid_until IS NULL`).
- **Single writer:** only `regenerate_room_qr` changes rows, in one transaction with `rooms.qr_token`. Both always name the same current token.
- **Never exposed to staff:** RLS is admin-only (§7). Staff receive only `qrTokenHash` through `get_my_rooms`.
- **Retention:** kept indefinitely. The table is small, and it is part of the proof trail.

### 3.3 cleaning_schedules
```sql
create table public.cleaning_schedules (
  id            uuid primary key default gen_random_uuid(),
  room_id       uuid not null references public.rooms (id) on delete restrict,
  assigned_to   uuid not null references public.profiles (id) on delete restrict,
  frequency     public.schedule_frequency not null,
  days_of_week  smallint[] null,                                            -- [EXT] ISO 1=Mon..7=Sun
  window_start  time not null,
  window_end    time not null,
  is_active     boolean not null default true,                              -- DERIVED from "deactivate"
  created_at    timestamptz not null default now(),                         -- [EXT]
  updated_at    timestamptz not null default now(),                         -- [EXT]
  constraint window_order check (window_end > window_start),               -- Q-10c (no overnight windows)
  constraint days_match_frequency check (
    (frequency = 'daily'  and days_of_week is null) or
    (frequency = 'weekly' and days_of_week is not null and cardinality(days_of_week) between 1 and 7
       and days_of_week <@ array[1,2,3,4,5,6,7]::smallint[])
  )
);
```
A trigger enforces that `assigned_to` has role `staff`. A CHECK can't reference another table.

### 3.4 scans
```sql
create table public.scans (
  id          uuid primary key,                          -- client-generated scan_id (SPEC) — no default
  room_id     uuid not null references public.rooms (id) on delete restrict,
  user_id     uuid not null references public.profiles (id) on delete restrict,
  scanned_at  timestamptz not null,                      -- device time at scan
  synced_at   timestamptz not null default now(),        -- server receipt time (D-17)
  client_clock_offset_ms integer null                    -- [EXT D-17] device clock minus server clock at last online contact
    check (client_clock_offset_ms between -86400000 and 86400000),
  clock_suspicious boolean generated always as (coalesce(abs(client_clock_offset_ms) > 120000, false)) stored,  -- [EXT D-17] |offset| > 2 min
  checklist   jsonb null check (checklist is null or jsonb_typeof(checklist) = 'array'),   -- snapshot of the configured items (D-16)
  photo_url   text null,                                 -- storage object PATH (not a URL); signed on read
  constraint scanned_before_synced check (scanned_at <= synced_at + interval '5 minutes')
);
```
`photo_url` keeps the spec's name, but it stores the **object path** (`{user_id}/{scan_id}.jpg`). A public URL would violate the private-bucket requirement. The API always returns signed URLs.

**Time columns (D-17):** `scanned_at` is the device's time and drives every window, status and bound. `synced_at` is the server's receipt time. `client_clock_offset_ms` is sent by the client and is only used to flag skew: `clock_suspicious` is `true` when the device clock was more than 2 min off. A suspicious scan is **kept**, not rejected. The bounds (`scanned_at` <= now + 5 min and >= now - 7 days) are enforced in `record_scan`.

### 3.5 audit_log (append-only, hash-chained). Full design in `AUDIT_LOG_DESIGN.md`
```sql
create table public.audit_log (
  id          bigint primary key,                        -- assigned by trigger under lock (see AUDIT §3)
  scan_id     uuid null references public.scans (id) on delete restrict,   -- null for admin actions (Q-27b)
  actor_id    uuid not null references public.profiles (id) on delete restrict,
  action      public.audit_action not null,
  payload     jsonb not null default '{}'::jsonb,        -- [EXT] snapshot hashed into the chain
  created_at  timestamptz not null,                      -- set by trigger (clock_timestamp())
  prev_hash   char(64) not null,
  hash        char(64) not null unique
);
```

### 3.7 app_settings [EXT, D-16 / Q-12]
Holds the checklist configuration, so it can change without a code release.
```sql
create table public.app_settings (
  key        text primary key check (key ~ '^[a-z_]+$'),
  value      jsonb not null,
  updated_at timestamptz not null default now()
);
-- seeded row:
-- key = 'checklist_items', value = [{"key":"floor_mopped","label":"Floor mopped"}, {"key":"bins_emptied","label":"Bins emptied"}, {"key":"surfaces_wiped","label":"Surfaces wiped"}, {"key":"supplies_restocked","label":"Supplies restocked"}]
```
- **These four items are engineering defaults, not confirmed company requirements.** Replace them through SQL or the seed (Q-12). No admin UI is in scope.
- Read by `get_my_rooms` (returned as `checklistTemplate`). Staff can read it through that function only, and there are no write policies.
- Each scan stores the snapshot it was made with (`scans.checklist`), so later changes never alter history.

### 3.6 push_tokens [EXT, bonus only]
`(id uuid pk, user_id uuid fk profiles on delete cascade, expo_push_token text unique, created_at)`, RLS: owner only.

## 4. Indexes
| Index | Serves |
|---|---|
| `room_qr_tokens (token)` PK | the scan token lookup (history, §3.2a) |
| `room_qr_tokens (room_id) where valid_until is null` unique | exactly one current token per room |
| `rooms (floor, lower(name))` unique | uniqueness + floor filter |
| `cleaning_schedules (assigned_to) where is_active` | `get_my_rooms`, the assignment RLS check |
| `cleaning_schedules (room_id) where is_active` | room detail, occurrences |
| `scans (room_id, scanned_at desc)` | occurrence matching, proof export, admin filter by room |
| `scans (user_id, scanned_at desc, id desc)` | `/scans/my` pagination, admin filter by staff |
| `scans (scanned_at desc)` | admin list by period, KPIs |
| `audit_log (scan_id)` | the scan → audit lookup |
| `audit_log (created_at)` | the period filter |
| (PK `audit_log.id`) | the ordered chain verification walk |

## 5. Functions (all `security definer`, `set search_path = ''`, `revoke execute ... from public, anon`, `grant execute ... to authenticated`)

| Function | Purpose | Caller check |
|---|---|---|
| `handle_new_user()` trigger on `auth.users` AFTER INSERT | inserts `profiles(id, name = raw_user_meta_data->>'name', role='staff')` | trigger only |
| `custom_access_token_hook(event jsonb) returns jsonb` | adds the claim `app_role` from `profiles.role` | granted to `supabase_auth_admin` only (per the Supabase docs) |
| `is_admin() returns boolean` (stable) | `coalesce(auth.jwt() ->> 'app_role', '') = 'admin'` | used in RLS |
| `generate_qr_token() returns text` | random token | internal |
| `get_my_rooms(p_date date) returns setof …` | occurrences of the caller's active schedules on `p_date` + status + `qr_token_hash` | `auth.uid()` must be staff |
| `record_scan(p_scan_id uuid, p_qr_token text, p_scanned_at timestamptz, p_checklist jsonb, p_client_clock_offset_ms int) returns jsonb` | §5.2 | staff |
| `sync_scans(p_items jsonb) returns jsonb` | loops `record_scan` inside `BEGIN … EXCEPTION` blocks (one sub-transaction per item) | staff |
| `attach_scan_photo(p_scan_id uuid, p_path text) returns jsonb` | sets `photo_url` once and appends audit `photo_attached` | owner |
| `set_room_photo(p_room_id uuid, p_path text default null) returns text` [EXT, D-44] | links (path) or unlinks (null) a room photo; the path must be `{roomId}/{uuid}.<jpg\|png\|webp>` and exist in `room-photos`; returns the previous path; audited by the rooms trigger | admin |
| `regenerate_room_qr(p_room_id uuid) returns text` | sets `valid_until = now()` on the current token, inserts the new one (`valid_from = now()`), updates `rooms.qr_token`, audit `qr_regenerated` with `payload {room_id, token_version}` (never the token) | admin |
| `schedule_occurrences(p_from date, p_to date, p_room uuid, p_user uuid) returns setof …` | §6 | admin (or staff for own rows, used by `get_my_rooms`) |
| `verify_audit_chain() returns jsonb` | AUDIT §5 | admin |
| `audit_log_before_insert()` trigger | locks, assigns id/created_at/prev_hash/hash | trigger |
| `audit_log_block_mutation()` trigger | raises on UPDATE/DELETE/TRUNCATE | trigger |
| `profiles_protect_role()` trigger | non-admins can't change `role` | trigger |

### 5.2 `record_scan` — atomic and idempotent (pseudo-SQL)
```sql
-- runs as definer; caller identity from auth.uid()
v_uid := auth.uid();  if v_uid is null then raise 'AUTH_REQUIRED';
if (auth.jwt() ->> 'app_role') is distinct from 'staff' then raise 'FORBIDDEN';

-- 1) idempotency fast-path (checked BEFORE token validation, so a retry of an
--    already-recorded scan still returns 'duplicate' even if the room's QR was regenerated since)
select * into v_existing from public.scans where id = p_scan_id;
if found then
  if v_existing.user_id <> v_uid then raise 'SCAN_ID_CONFLICT'; end if;
  -- same user: if the token (history included) resolves to a DIFFERENT room, the client reused a scan_id → conflict
  select room_id into v_token_room from public.room_qr_tokens where token = p_qr_token;
  if found and v_token_room <> v_existing.room_id then raise 'SCAN_ID_CONFLICT'; end if;
  -- otherwise return the existing scan unchanged (first write wins)
  return jsonb_build_object('result','duplicate','scan', to_jsonb(v_existing));
end if;

-- 2) validate token → room against the token history (D-15): the token must have been current at scanned_at
select t.room_id into v_room
  from public.room_qr_tokens t join public.rooms r on r.id = t.room_id
 where t.token = p_qr_token and r.is_active
   and t.valid_from <= p_scanned_at
   and (t.valid_until is null or p_scanned_at < t.valid_until);
if not found then raise 'QR_TOKEN_INVALID'; end if;

-- 3) assignment (Q-11)
if not exists (select 1 from public.cleaning_schedules
               where room_id = v_room and assigned_to = v_uid and is_active) then
  raise 'ROOM_NOT_ASSIGNED';
end if;

-- 4) time bounds (Q-16b). Skew is only flagged (clock_suspicious), never rejected (D-17)
if p_scanned_at > now() + interval '5 minutes' or p_scanned_at < now() - interval '7 days' then
  raise 'SCANNED_AT_OUT_OF_RANGE';
end if;

-- 5) insert; ON CONFLICT covers the race where two requests pass step 1 concurrently
insert into public.scans (id, room_id, user_id, scanned_at, client_clock_offset_ms, checklist)
values (p_scan_id, v_room, v_uid, p_scanned_at, p_client_clock_offset_ms, p_checklist)
on conflict (id) do nothing
returning * into v_scan;

if v_scan.id is null then        -- lost the race → re-read and apply the step-1 rules
  select * into v_existing from public.scans where id = p_scan_id;
  if v_existing.user_id <> v_uid or v_existing.room_id <> v_room then raise 'SCAN_ID_CONFLICT'; end if;
  return jsonb_build_object('result','duplicate','scan', to_jsonb(v_existing));
end if;

-- 6) audit entry in the SAME transaction (hash computed by trigger)
insert into public.audit_log (scan_id, actor_id, action, payload)
values (v_scan.id, v_uid, 'scan_created',
        jsonb_build_object('room_id', v_room, 'user_id', v_uid,
                           'scanned_at', v_scan.scanned_at, 'synced_at', v_scan.synced_at,
                           'clock_suspicious', v_scan.clock_suspicious,
                           'checklist', v_scan.checklist));
return jsonb_build_object('result','created','scan', to_jsonb(v_scan));
```
Errors are raised with a stable `SQLSTATE` (a custom `P0001` + the message code), which the Fastify error handler maps to the HTTP status and `code` in API §1.1.

## 6. Schedules → occurrences → status (computed, AD-08)

### 6.1 Occurrence generation
For each active schedule and each date `d` in `[p_from, p_to]` (facility time zone `app_timezone()`, default `'Africa/Cairo'`, Q-10d):
- `daily` → an occurrence every day. `weekly` → only if `extract(isodow from d) = any(days_of_week)`.
- Only dates on or after `created_at::date` (local) are counted, so a schedule never produces "missed" history from before it existed.
- `window_start_ts = (d + window_start) at time zone tz`, `window_end_ts = (d + window_end) at time zone tz`.

### 6.2 Status
```
done     ⇔ ∃ scan s: s.room_id = schedule.room_id
                 AND s.scanned_at ∈ [window_start_ts, window_end_ts]
                 AND (Q-16a: s.user_id = schedule.assigned_to  — proposed default: ANY assigned staff of that room)
overdue  ⇔ NOT done AND now() > window_end_ts AND d = today
missed   ⇔ NOT done AND d < today
due      ⇔ NOT done AND now() ≤ window_end_ts AND d = today
```
A scan outside every window is still stored (proof of presence) and shown as `withinWindow=false` / `lateScan`, but it doesn't make the occurrence `done` (Q-16).

### 6.3 Known limitation
Because occurrences are computed from the **current** schedule row, editing a schedule's window or frequency rewrites how past days are evaluated. Options (Q-10e): (a) accept it and document it; (b) **recommended:** the PATCH of frequency/window/assignee deactivates the old schedule and creates a new one (history stays correct, the API shape is unchanged); (c) schedule version history.

## 7. Row Level Security (sketch)
```sql
alter table public.profiles enable row level security;
alter table public.rooms enable row level security;
alter table public.cleaning_schedules enable row level security;
alter table public.scans enable row level security;
alter table public.audit_log enable row level security;

-- profiles
create policy profiles_select_own_or_admin on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()));
create policy profiles_update_own_name on public.profiles for update to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()))
  with check (id = (select auth.uid()) or (select public.is_admin()));     -- role change blocked by trigger for non-admins

-- rooms: admin only (staff go through get_my_rooms → no qr_token exposure)
create policy rooms_admin_all on public.rooms for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

-- cleaning_schedules
create policy schedules_admin_all on public.cleaning_schedules for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create policy schedules_staff_select_own on public.cleaning_schedules for select to authenticated
  using (assigned_to = (select auth.uid()));

-- room_qr_tokens: admin read only; staff never see tokens (they get qrTokenHash via get_my_rooms)
create policy room_qr_tokens_admin_select on public.room_qr_tokens for select to authenticated
  using ((select public.is_admin()));
-- scans: read-only via RLS; writes only through SECURITY DEFINER RPCs
create policy scans_select_own_or_admin on public.scans for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));
-- (no insert/update/delete policies → denied for authenticated/anon)

-- audit_log: admin read only; no write policies. Mutation triggers block application roles; they do NOT stop the table owner (AUDIT §7)
create policy audit_admin_select on public.audit_log for select to authenticated
  using ((select public.is_admin()));

-- storage (bucket 'scan-photos', public = false)
create policy photos_insert_own on storage.objects for insert to authenticated
  with check (bucket_id = 'scan-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy photos_select_own_or_admin on storage.objects for select to authenticated
  using (bucket_id = 'scan-photos' and ((storage.foldername(name))[1] = (select auth.uid())::text or (select public.is_admin())));
-- storage (bucket 'room-photos', public = false) [EXT, D-44]: admin insert/delete; select for admins and for staff
-- with an active schedule of the room ((storage.foldername(name))[1] = room id). Paths: {roomId}/{uuid}.<ext>.
```
`(select auth.uid())` wrapping is the Supabase-recommended pattern for policy performance. Also: `revoke all on all tables in schema public from anon;` and Realtime publication: `alter publication supabase_realtime add table public.scans;` (bonus).

## 8. Seed data (DL-03, DL-04)
Implemented in P1 as `backend/supabase/seed.sql` (D-29). The points below are the implementation, and they replace the TypeScript plan where they differ.
- Users (through the Auth admin API with the service role, in the seed script only): `admin@cleaningplan.test` (admin), `staff@cleaningplan.test` (staff), plus 2–3 more staff for realistic KPIs. Passwords come from env or are printed by the seed, never committed (the README states the demo credentials, Q-07b).
- 12 rooms: floor 1 (101–106) and floor 2 (201–206).
- Schedules: a mix of daily windows (08:00–09:00, 11:00–12:00, 15:00–16:00) and weekly (Mon/Wed/Fri), assigned across the staff. Plus two all-day (00:00–23:59) daily demo schedules for `staff@` on Rooms 102 and 104, so a window is open whenever the videos are recorded.
- One week of scans (D-7 … D-1 + today's morning), created through `record_scan` logic so the **audit chain is valid**, with:
  - ≥ 1 **missed** occurrence (no scan),
  - ≥ 1 late scan (outside the window → `lateScan`),
  - some scans with `synced_at` > `scanned_at` by minutes or hours (simulating offline),
  - a few with a checklist and photos (sample images uploaded to the bucket),
  - a few with `client_clock_offset_ms` beyond ±2 min (`clock_suspicious = true`), and one QR rotation with a scan made before it that still validates through `room_qr_tokens`,
  - the `checklist_items` row in `app_settings`.
- The seed is idempotent (fixed UUIDs, `on conflict do nothing`) and refuses to run unless `NODE_ENV !== 'production'`.

## 9. Implementation notes (P1, as built)
These are the differences between the design above and the migrations in `backend/supabase/migrations/`. Each one is also a decision in `DECISIONS.md`.

| Topic | As built | Why |
|---|---|---|
| Timezone helper | `public.app_timezone()` reads `app_settings.app_timezone` (default `Africa/Cairo`). The earlier name `facility_timezone` is retired. | Matches `rules/database.md` (D-13). |
| Token generation | `rooms.qr_token` defaults to `generate_qr_token()`, and `authenticated` has execute on it. | Column defaults run with the caller's privileges (D-20). |
| Token validity | `regenerate_room_qr` and the initial token use `clock_timestamp()`. | Keeps `valid_until > valid_from` even inside one transaction (D-15). |
| Writes to rooms and schedules | Clients get column-level grants only. `qr_token` and `id` can't be set by clients. Admin changes are audited by triggers (`audit_room_change`, `audit_schedule_change`). | D-31. |
| `schedule_occurrences` | SECURITY DEFINER with a guard: staff may only read their own schedules, admins may read everything. `p_now` is explicit. | "Done" needs every scan of a room, which RLS hides from staff (D-30). |
| `get_my_rooms` | Returns `{date, timezone, checklistTemplate, items}`. `completedScan` is `{id, scannedAt}` (Q-35). | Matches the API spec with the open question noted. |
| `record_scan` | Uses `now()` for the time bounds and takes no client clock. Duplicate check first, then token history, then assignment, then bounds, then insert and audit in one transaction. | D-30 and OFFLINE §10. |
| `sync_scans` | One sub-transaction per item. Only P0001 domain errors become a per-item `rejected` result. Other errors fail the request. | G5. Zod validates the item shape at the API (P2). |
| `verify_audit_chain` | Admin only. Reasons: SEQUENCE_GAP, PREV_HASH_MISMATCH, HASH_MISMATCH, SCAN_MISMATCH, SCAN_UNAUDITED. | AUDIT §5. |
| Access control | `revoke execute` on all functions, then grants only for the RPCs and `is_admin`. Table grants start from nothing, then column-level writes. | Deny by default (`rules/database.md`). |
| Seed | SQL, idempotent (exits if the admin exists). 5 users, 12 rooms, 17 schedules, a 45-day history of scans (missed, late, offline and suspicious clocks all present), one rotated QR token. | D-29. |
| Photos bucket | `scan-photos`, private, 5 MB, JPEG/PNG/WebP, path `{userId}/{scanId}.<ext>`. No update policy. Delete only for an owner's object that no scan points to (P2, D-34), so attached photos are immutable. | D-21. Seeded photos are not included. |
| Checklist versions (Q-37) | `checklist_templates(version, items, created_at, created_by)`, immutable (update/delete blocked by trigger). `scans.checklist_version` FK. `publish_checklist_template` (admin), `get_checklist_templates`, `checklist_is_valid` (internal). `record_scan` gained `p_checklist_version` and checks the checklist against it. The checklist moved out of `app_settings`. | D-37. pgTAP `11_checklist_versions.test.sql`. |
| Room priority and photo (D-44) | Migration `20261221090000_room_priority_photo.sql`: `rooms.priority` (check high/medium/low, default medium, column grants for insert/update), `rooms.photo_path` (no client grant), private bucket `room-photos` (5 MB, JPEG/PNG/WebP) with policies `room_photos_insert_admin`, `room_photos_delete_admin`, `room_photos_select_admin_or_assigned`, `set_room_photo` (admin), `audit_room_change` now records `priority`, `has_photo` and `photo_change` (set/removed) under `room_updated`, and `get_my_rooms` returns `room.priority` and `room.photoPath` (signed by the API, never sent). Seed rooms get a mix of priorities, no photos. | D-44. pgTAP `12_room_priority_photo.test.sql`. |
| API support (P2) | Migration `20261220110000_api_support.sql`: `scan_to_json` (internal), `get_scan`, `get_scans`, `list_scans`, `list_staff`, `list_audit`, `get_checklist_template`, `replace_schedule`. | D-33. pgTAP `10_api_support.test.sql`. |
