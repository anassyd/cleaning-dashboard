-- Q-37 (owner decision, 2026-12-20): versioned checklist templates.
-- A scan is validated against the checklist VERSION the staff member used at scan time, never
-- forced to match the current template. Old offline scans keep syncing after a template change.
-- Source: DECISIONS D-37.
--
-- Rules:
--  * Templates are immutable once published (a scan's proof must not change later).
--  * Publishing a new template adds a version. The current template is the highest version.
--  * record_scan checks the checklist keys against the declared version. Without a declared
--    version (older clients) a key must exist in SOME published version.
--  * Each scan stores the version it used (scans.checklist_version), next to its snapshot.

create table public.checklist_templates (
  version     integer primary key check (version >= 1),
  items       jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 20),
  created_at  timestamptz not null default now(),
  created_by  uuid null references public.profiles (id) on delete restrict
);
create index checklist_templates_created_by_idx on public.checklist_templates (created_by);
alter table public.checklist_templates enable row level security;

-- Version 1 = the configured defaults. app_settings no longer holds the checklist (one source of truth).
insert into public.checklist_templates (version, items)
select 1, a.value from public.app_settings a where a.key = 'checklist_items';
delete from public.app_settings where key = 'checklist_items';

create or replace function public.checklist_templates_block_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'checklist templates are immutable; publish a new version' using errcode = 'P0001';
end;
$$;

create trigger checklist_templates_block_update_delete
  before update or delete on public.checklist_templates
  for each row execute function public.checklist_templates_block_mutation();

alter table public.scans
  add column checklist_version integer null references public.checklist_templates (version) on delete restrict;
create index scans_checklist_version_idx on public.scans (checklist_version);

-- ---------- Internal: is this checklist valid for this version? ----------
-- Valid: every key exists in the declared version (or in some version when none is declared),
-- and no key repeats. Not granted to clients.
create or replace function public.checklist_is_valid(p_checklist jsonb, p_version integer)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_allowed text[];
begin
  if p_version is not null then
    select array_agg(e ->> 'key') into v_allowed
      from public.checklist_templates t, jsonb_array_elements(t.items) e
     where t.version = p_version;
    if v_allowed is null then
      return false;          -- unknown version
    end if;
  else
    select array_agg(distinct e ->> 'key') into v_allowed
      from public.checklist_templates t, jsonb_array_elements(t.items) e;
  end if;

  if p_checklist is null or jsonb_array_length(p_checklist) = 0 then
    return true;
  end if;

  return not exists (
           select 1 from jsonb_array_elements(p_checklist) c
            where not ((c ->> 'key') = any (coalesce(v_allowed, '{}')))
         )
     and (select count(*) = count(distinct c ->> 'key') from jsonb_array_elements(p_checklist) c);
end;
$$;

-- ---------- Publish a new template version (admin only) ----------
create or replace function public.publish_checklist_template(p_items jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := auth.uid();
  v_version integer;
begin
  if v_uid is null or not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 20
     or exists (
       select 1 from jsonb_array_elements(p_items) e
        where jsonb_typeof(e) <> 'object'
           or coalesce(e ->> 'key', '') !~ '^[a-z0-9_]{1,50}$'
           or char_length(btrim(coalesce(e ->> 'label', ''))) not between 1 and 100
     )
     or (select count(*) <> count(distinct e ->> 'key') from jsonb_array_elements(p_items) e) then
    raise exception 'VALIDATION_FAILED' using errcode = 'P0001';
  end if;

  perform pg_advisory_xact_lock(hashtext('public.checklist_templates'));
  select coalesce(max(t.version), 0) + 1 into v_version from public.checklist_templates t;

  insert into public.checklist_templates (version, items, created_by)
  select v_version,
         jsonb_agg(jsonb_build_object('key', e ->> 'key', 'label', btrim(e ->> 'label')) order by ord),
         v_uid
    from jsonb_array_elements(p_items) with ordinality as x(e, ord);

  return v_version;
end;
$$;

-- ---------- All versions (validation in the API), and the current one ----------
create or replace function public.get_checklist_templates()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role text := auth.jwt() ->> 'app_role';
begin
  if auth.uid() is null or (v_role is distinct from 'staff' and v_role is distinct from 'admin') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return coalesce(
    (select jsonb_agg(jsonb_build_object('version', t.version, 'items', t.items) order by t.version) from public.checklist_templates t),
    '[]'::jsonb
  );
end;
$$;

-- Kept for compatibility: the CURRENT template's items.
create or replace function public.get_checklist_template()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role text := auth.jwt() ->> 'app_role';
begin
  if auth.uid() is null or (v_role is distinct from 'staff' and v_role is distinct from 'admin') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return coalesce((select t.items from public.checklist_templates t order by t.version desc limit 1), '[]'::jsonb);
end;
$$;

-- ---------- get_my_rooms: same signature, now with the current version ----------
create or replace function public.get_my_rooms(
  p_date date default null,
  p_now  timestamptz default now()
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid       uuid := auth.uid();
  v_zone      text := public.app_timezone();
  v_date      date;
  v_items     jsonb;
  v_version   integer;
  v_checklist jsonb;
begin
  if v_uid is null or (auth.jwt() ->> 'app_role') is distinct from 'staff' then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  v_date := coalesce(p_date, (p_now at time zone v_zone)::date);

  select coalesce(jsonb_agg(
           jsonb_build_object(
             'scheduleId', o.schedule_id,
             'room', jsonb_build_object('id', r.id, 'name', r.name, 'floor', r.floor),
             'windowStart', to_char(s.window_start, 'HH24:MI'),
             'windowEnd', to_char(s.window_end, 'HH24:MI'),
             'status', o.status,
             'completedScan', case when o.done_scan_id is null then null
                                   else jsonb_build_object('id', o.done_scan_id, 'scannedAt', o.done_scanned_at) end,
             'qrTokenHash', encode(extensions.digest(convert_to(r.qr_token, 'UTF8'), 'sha256'), 'hex')
           )
           order by o.window_start_ts, r.name
         ), '[]'::jsonb)
    into v_items
    from public.schedule_occurrences(v_date, v_date, null, v_uid, p_now) o
    join public.cleaning_schedules s on s.id = o.schedule_id
    join public.rooms r on r.id = o.room_id;

  select t.version, t.items into v_version, v_checklist
    from public.checklist_templates t order by t.version desc limit 1;

  return jsonb_build_object(
    'date', v_date,
    'timezone', v_zone,
    'checklistVersion', v_version,
    'checklistTemplate', coalesce(v_checklist, '[]'::jsonb),
    'items', v_items
  );
end;
$$;

-- ---------- record_scan with the checklist version (replaces the 5-argument version) ----------
drop function public.record_scan(uuid, text, timestamptz, jsonb, integer);

create function public.record_scan(
  p_scan_id                uuid,
  p_qr_token               text,
  p_scanned_at             timestamptz,
  p_checklist              jsonb default null,
  p_client_clock_offset_ms integer default null,
  p_checklist_version      integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid         uuid := auth.uid();
  v_room        uuid;
  v_token_room  uuid;
  v_existing    public.scans%rowtype;
  v_scan        public.scans%rowtype;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = 'P0001';
  end if;
  if (auth.jwt() ->> 'app_role') is distinct from 'staff' then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  -- 1) Idempotency first (unchanged): a retry of a recorded scan is a duplicate.
  select * into v_existing from public.scans s where s.id = p_scan_id;
  if found then
    if v_existing.user_id <> v_uid then
      raise exception 'SCAN_ID_CONFLICT' using errcode = 'P0001';
    end if;
    select t.room_id into v_token_room from public.room_qr_tokens t where t.token = p_qr_token;
    if found and v_token_room <> v_existing.room_id then
      raise exception 'SCAN_ID_CONFLICT' using errcode = 'P0001';
    end if;
    return jsonb_build_object('result', 'duplicate', 'scan', to_jsonb(v_existing));
  end if;

  -- 2) Token → room, against the history (D-15).
  select t.room_id into v_room
    from public.room_qr_tokens t
    join public.rooms r on r.id = t.room_id
   where t.token = p_qr_token
     and r.is_active
     and t.valid_from <= p_scanned_at
     and (t.valid_until is null or p_scanned_at < t.valid_until);
  if not found then
    raise exception 'QR_TOKEN_INVALID' using errcode = 'P0001';
  end if;

  -- 3) Assignment (D-19).
  if not exists (
    select 1 from public.cleaning_schedules s
     where s.room_id = v_room and s.assigned_to = v_uid and s.is_active
  ) then
    raise exception 'ROOM_NOT_ASSIGNED' using errcode = 'P0001';
  end if;

  -- 4) Time bounds (Q-16b). Skew is flagged, never rejected (D-17).
  if p_scanned_at > now() + interval '5 minutes' or p_scanned_at < now() - interval '7 days' then
    raise exception 'SCANNED_AT_OUT_OF_RANGE' using errcode = 'P0001';
  end if;

  -- 5) Checklist against the version the staff member used (D-37), not the current one.
  if not public.checklist_is_valid(p_checklist, p_checklist_version) then
    raise exception 'VALIDATION_FAILED' using errcode = 'P0001';
  end if;

  -- 6) Insert. ON CONFLICT covers two requests that both passed step 1.
  insert into public.scans (id, room_id, user_id, scanned_at, client_clock_offset_ms, checklist, checklist_version)
  values (p_scan_id, v_room, v_uid, p_scanned_at, p_client_clock_offset_ms, p_checklist, p_checklist_version)
  on conflict (id) do nothing
  returning * into v_scan;

  if v_scan.id is null then
    select * into v_existing from public.scans s where s.id = p_scan_id;
    if v_existing.user_id <> v_uid or v_existing.room_id <> v_room then
      raise exception 'SCAN_ID_CONFLICT' using errcode = 'P0001';
    end if;
    return jsonb_build_object('result', 'duplicate', 'scan', to_jsonb(v_existing));
  end if;

  -- 7) Audit entry in the same transaction. The version is part of the attested facts.
  insert into public.audit_log (scan_id, actor_id, action, payload)
  values (
    v_scan.id, v_uid, 'scan_created',
    jsonb_build_object(
      'room_id', v_room,
      'user_id', v_uid,
      'scanned_at', v_scan.scanned_at,
      'synced_at', v_scan.synced_at,
      'clock_suspicious', v_scan.clock_suspicious,
      'checklist', v_scan.checklist,
      'checklist_version', v_scan.checklist_version
    )
  );

  return jsonb_build_object('result', 'created', 'scan', to_jsonb(v_scan));
end;
$$;

-- ---------- sync_scans: same signature, passes the checklist version per item ----------
create or replace function public.sync_scans(p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item    jsonb;
  v_result  jsonb;
  v_results jsonb := '[]'::jsonb;
  v_code    text;
begin
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 100 then
    raise exception 'VALIDATION_FAILED' using errcode = 'P0001';
  end if;

  for v_item in
    select e.value from jsonb_array_elements(p_items) as e(value) order by e.value ->> 'scannedAt'
  loop
    begin
      v_result := public.record_scan(
        (v_item ->> 'scanId')::uuid,
        v_item ->> 'qrToken',
        (v_item ->> 'scannedAt')::timestamptz,
        v_item -> 'checklist',
        (v_item ->> 'clientClockOffsetMs')::integer,
        (v_item ->> 'checklistVersion')::integer
      );
      v_results := v_results || jsonb_build_array(jsonb_build_object(
        'scanId', v_item ->> 'scanId',
        'result', v_result ->> 'result',
        'scan', v_result -> 'scan'
      ));
    exception when sqlstate 'P0001' then
      get stacked diagnostics v_code = message_text;
      v_results := v_results || jsonb_build_array(jsonb_build_object(
        'scanId', v_item ->> 'scanId',
        'result', 'rejected',
        'error', jsonb_build_object('code', v_code)
      ));
    end;
  end loop;

  return jsonb_build_object('results', v_results, 'serverTime', now());
end;
$$;

-- ---------- scan_to_json: now with the checklist version ----------
create or replace function public.scan_to_json(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', s.id,
    'room', jsonb_build_object('id', r.id, 'name', r.name, 'floor', r.floor),
    'user', jsonb_build_object('id', u.id, 'name', u.name),
    'scannedAt', s.scanned_at,
    'syncedAt', s.synced_at,
    'clockSuspicious', s.clock_suspicious,
    'checklist', s.checklist,
    'checklistVersion', s.checklist_version,
    'photoPath', s.photo_url,
    'withinWindow', exists (
      select 1
        from public.cleaning_schedules cs
       where cs.room_id = s.room_id
         and (cs.created_at at time zone public.app_timezone())::date <= (s.scanned_at at time zone public.app_timezone())::date
         and (cs.is_active or cs.updated_at > s.scanned_at)
         and (cs.frequency = 'daily'
              or extract(isodow from (s.scanned_at at time zone public.app_timezone()))::smallint = any (cs.days_of_week))
         and (s.scanned_at at time zone public.app_timezone())::time between cs.window_start and cs.window_end
    )
  )
  from public.scans s
  join public.rooms r on r.id = s.room_id
  join public.profiles u on u.id = s.user_id
  where s.id = p_id;
$$;

-- ---------- Grants ----------
revoke all on public.checklist_templates from anon, authenticated;
grant select on public.checklist_templates to authenticated;
create policy checklist_templates_admin_select on public.checklist_templates for select to authenticated
  using ((select public.is_admin()));

revoke execute on function public.checklist_is_valid(jsonb, integer) from public, anon, authenticated;
revoke execute on function public.checklist_templates_block_mutation() from public, anon, authenticated;
revoke execute on function public.publish_checklist_template(jsonb) from public, anon;
revoke execute on function public.get_checklist_templates() from public, anon;
revoke execute on function public.record_scan(uuid, text, timestamptz, jsonb, integer, integer) from public, anon;
revoke execute on function public.scan_to_json(uuid) from public, anon, authenticated;

grant execute on function public.publish_checklist_template(jsonb) to authenticated;
grant execute on function public.get_checklist_templates() to authenticated;
grant execute on function public.record_scan(uuid, text, timestamptz, jsonb, integer, integer) to authenticated;
