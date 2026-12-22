-- Core schema: extensions, enums, tables, constraints, indexes, reference settings.
-- Source: docs/architecture/DATABASE_DESIGN.md §2–4 and §3.7; decisions D-12, D-15, D-16, D-17, D-18.
-- No RLS, grants or functions here (see later migrations). Rows are created only through
-- the application functions or the local seed.

create extension if not exists pgcrypto with schema extensions;

create type public.app_role as enum ('staff', 'admin');
create type public.schedule_frequency as enum ('daily', 'weekly');
create type public.audit_action as enum (
  'scan_created', 'photo_attached',
  'room_created', 'room_updated', 'qr_regenerated',
  'schedule_created', 'schedule_updated'
);

-- URL-safe random token: 32 bytes of entropy, base64 with +/= replaced (256 bits).
create or replace function public.generate_qr_token()
returns text
language sql
volatile
set search_path = ''
as $$
  select translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_');
$$;

-- profiles: one row per auth user. Email stays in auth.users.
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 100),
  role        public.app_role not null default 'staff',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- rooms: qr_token is the CURRENT token. Its history lives in room_qr_tokens (D-15).
create table public.rooms (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(btrim(name)) between 1 and 100),
  floor       smallint not null check (floor between -5 and 200),
  qr_token    text not null unique default public.generate_qr_token(),
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index rooms_floor_lower_name_uq on public.rooms (floor, lower(name));

-- Every token a room has had. valid_until IS NULL marks the current token.
create table public.room_qr_tokens (
  token        text primary key,
  room_id      uuid not null references public.rooms (id) on delete restrict,
  valid_from   timestamptz not null,
  valid_until  timestamptz null,
  constraint room_qr_tokens_valid_interval check (valid_until is null or valid_until > valid_from)
);
create unique index room_qr_tokens_one_current_uq on public.room_qr_tokens (room_id) where valid_until is null;

create table public.cleaning_schedules (
  id            uuid primary key default gen_random_uuid(),
  room_id       uuid not null references public.rooms (id) on delete restrict,
  assigned_to   uuid not null references public.profiles (id) on delete restrict,
  frequency     public.schedule_frequency not null,
  days_of_week  smallint[] null,
  window_start  time not null,
  window_end    time not null,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint cleaning_schedules_window_order check (window_end > window_start),
  constraint cleaning_schedules_days_match_frequency check (
    (frequency = 'daily'  and days_of_week is null) or
    (frequency = 'weekly' and days_of_week is not null and cardinality(days_of_week) between 1 and 7
       and days_of_week <@ array[1,2,3,4,5,6,7]::smallint[])
  )
);
create index cleaning_schedules_assigned_active_idx on public.cleaning_schedules (assigned_to) where is_active;
create index cleaning_schedules_room_active_idx on public.cleaning_schedules (room_id) where is_active;

-- scans: id is the client scan_id (idempotency key). Times: device (scanned_at) and server (synced_at), D-17.
create table public.scans (
  id                     uuid primary key,
  room_id                uuid not null references public.rooms (id) on delete restrict,
  user_id                uuid not null references public.profiles (id) on delete restrict,
  scanned_at             timestamptz not null,
  synced_at              timestamptz not null default now(),
  client_clock_offset_ms integer null
    check (client_clock_offset_ms between -86400000 and 86400000),
  clock_suspicious       boolean generated always as (coalesce(abs(client_clock_offset_ms) > 120000, false)) stored,
  checklist              jsonb null check (checklist is null or jsonb_typeof(checklist) = 'array'),
  photo_url              text null,
  constraint scans_scanned_before_synced check (scanned_at <= synced_at + interval '5 minutes')
);
create index scans_room_id_scanned_at_idx on public.scans (room_id, scanned_at desc);
create index scans_user_id_scanned_at_idx on public.scans (user_id, scanned_at desc, id desc);
create index scans_scanned_at_idx on public.scans (scanned_at desc);

-- audit_log: append-only hash chain (AUDIT_LOG_DESIGN). Triggers and grants come later.
create table public.audit_log (
  id          bigint primary key,
  scan_id     uuid null references public.scans (id) on delete restrict,
  actor_id    uuid not null references public.profiles (id) on delete restrict,
  action      public.audit_action not null,
  payload     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null,
  prev_hash   char(64) not null,
  hash        char(64) not null unique
);
create index audit_log_scan_id_idx on public.audit_log (scan_id);
create index audit_log_created_at_idx on public.audit_log (created_at);

-- app_settings: configuration. Checklist items are engineering defaults, not confirmed requirements (D-16).
create table public.app_settings (
  key         text primary key check (key ~ '^[a-z_]+$'),
  value       jsonb not null,
  updated_at  timestamptz not null default now()
);

insert into public.app_settings (key, value) values
  ('app_timezone', '"Africa/Cairo"'::jsonb),
  ('checklist_items', '[
     {"key": "floor_mopped",      "label": "Floor mopped"},
     {"key": "bins_emptied",      "label": "Bins emptied"},
     {"key": "surfaces_wiped",    "label": "Surfaces wiped"},
     {"key": "supplies_restocked", "label": "Supplies restocked"}
   ]'::jsonb);

-- Row Level Security on every table, in the migration that creates it (rules/database.md).
-- Policies are added in 20261220100500_rls_grants_storage.sql. With RLS on and no policy,
-- a table is closed to every client role.
alter table public.profiles enable row level security;
alter table public.rooms enable row level security;
alter table public.room_qr_tokens enable row level security;
alter table public.cleaning_schedules enable row level security;
alter table public.scans enable row level security;
alter table public.audit_log enable row level security;
alter table public.app_settings enable row level security;

-- Foreign-key indexes (rules/database.md). Partial indexes above cover the active-schedule lookups.
create index audit_log_actor_id_idx on public.audit_log (actor_id);
create index room_qr_tokens_room_id_idx on public.room_qr_tokens (room_id);
