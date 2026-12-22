-- Per-room checklists (D-51, owner request 2026-12-21).
-- An admin writes the tasks of each room from the dashboard. A room without a template of its own
-- uses the global one. Templates stay immutable and versioned (D-37):
--  * `version` stays the template's unique id (one sequence for all templates). Scans keep
--    referencing it in scans.checklist_version, so old clients (which send the global version) and
--    old snapshots are unaffected.
--  * `revision` is the number shown to people: counted per room (room_id) and, for the global
--    template, among global templates.
--  * A room row with an EMPTY item list is a "reset to default" marker: from then on the room uses
--    the global template again. History is kept (nothing is updated or deleted).

alter table public.checklist_templates
  add column room_id  uuid null references public.rooms (id) on delete restrict,
  add column revision integer null;

-- Existing rows are all global: revision = version. The immutability trigger is paused for this
-- one backfill only.
alter table public.checklist_templates disable trigger checklist_templates_block_update_delete;
update public.checklist_templates set revision = version;
alter table public.checklist_templates enable trigger checklist_templates_block_update_delete;

alter table public.checklist_templates
  alter column revision set not null,
  add constraint checklist_templates_revision_check check (revision >= 1),
  drop constraint checklist_templates_items_check,
  add constraint checklist_templates_items_check check (
    jsonb_typeof(items) = 'array'
    and (jsonb_array_length(items) between 1 and 20
         or (room_id is not null and jsonb_array_length(items) = 0))
  );

create unique index checklist_templates_room_id_revision_key
  on public.checklist_templates (room_id, revision) nulls not distinct;
create index checklist_templates_room_id_version_idx on public.checklist_templates (room_id, version desc);

-- ---------- Internal: the effective template of a room (its latest own template, else the global one) ----------
create or replace function public.effective_checklist(p_room_id uuid)
returns table (version integer, revision integer, items jsonb, is_custom boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with own as (
    select t.version, t.revision, t.items
      from public.checklist_templates t
     where p_room_id is not null and t.room_id = p_room_id
     order by t.version desc
     limit 1
  ), global as (
    select t.version, t.revision, t.items
      from public.checklist_templates t
     where t.room_id is null
     order by t.version desc
     limit 1
  )
  select o.version, o.revision, o.items, true from own o where jsonb_array_length(o.items) > 0
  union all
  select g.version, g.revision, g.items, false from global g
   where not exists (select 1 from own o where jsonb_array_length(o.items) > 0)
$$;

-- ---------- Internal: is this checklist valid for this version, for this room? ----------
-- With a declared version: the template must exist and be global or this room's own.
-- Without one (older clients): every key must exist in a global template or one of this room's.
create or replace function public.checklist_is_valid(p_checklist jsonb, p_version integer, p_room_id uuid)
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
     where t.version = p_version
       and (t.room_id is null or t.room_id = p_room_id);
    if v_allowed is null then
      return false;          -- unknown version, or another room's template
    end if;
  else
    select array_agg(distinct e ->> 'key') into v_allowed
      from public.checklist_templates t, jsonb_array_elements(t.items) e
     where t.room_id is null or t.room_id = p_room_id;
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

-- ---------- Global publish: now also sets the revision ----------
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

  insert into public.checklist_templates (version, revision, room_id, items, created_by)
  select v_version,
         (select coalesce(max(t.revision), 0) + 1 from public.checklist_templates t where t.room_id is null),
         null,
         jsonb_agg(jsonb_build_object('key', e ->> 'key', 'label', btrim(e ->> 'label')) order by ord),
         v_uid
    from jsonb_array_elements(p_items) with ordinality as x(e, ord);

  return v_version;
end;
$$;

-- ---------- Admin: a room's effective checklist ----------
create or replace function public.get_room_checklist(p_room_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row record;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.rooms r where r.id = p_room_id) then
    raise exception 'ROOM_NOT_FOUND' using errcode = 'P0001';
  end if;

  select * into v_row from public.effective_checklist(p_room_id);
  return jsonb_build_object(
    'items', coalesce(v_row.items, '[]'::jsonb),
    'version', coalesce(v_row.revision, 0),
    'templateVersion', v_row.version,
    'isCustom', coalesce(v_row.is_custom, false)
  );
end;
$$;

-- ---------- Admin: publish a room's checklist (labels only; keys are generated) ----------
-- p_labels: [{ "label": "..." }], 0–20 items. An empty list resets the room to the global template.
-- One transaction: the new immutable version plus its audit entry.
create or replace function public.publish_room_checklist(p_room_id uuid, p_labels jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := auth.uid();
  v_version  integer;
  v_revision integer;
  v_items    jsonb;
  v_current  jsonb;
begin
  if v_uid is null or not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.rooms r where r.id = p_room_id) then
    raise exception 'ROOM_NOT_FOUND' using errcode = 'P0001';
  end if;
  if p_labels is null or jsonb_typeof(p_labels) <> 'array' or jsonb_array_length(p_labels) > 20
     or exists (
       select 1 from jsonb_array_elements(p_labels) e
        where jsonb_typeof(e) <> 'object'
           or char_length(btrim(coalesce(e ->> 'label', ''))) not between 1 and 100
     ) then
    raise exception 'VALIDATION_FAILED' using errcode = 'P0001';
  end if;

  v_items := coalesce(
    (select jsonb_agg(jsonb_build_object('key', 'item_' || ord, 'label', btrim(e ->> 'label')) order by ord)
       from jsonb_array_elements(p_labels) with ordinality as x(e, ord)),
    '[]'::jsonb
  );

  perform pg_advisory_xact_lock(hashtext('public.checklist_templates'));

  -- Nothing to publish: a reset of a room that already uses the default.
  select t.items into v_current
    from public.checklist_templates t where t.room_id = p_room_id order by t.version desc limit 1;
  if jsonb_array_length(v_items) = 0 and (v_current is null or jsonb_array_length(v_current) = 0) then
    return public.get_room_checklist(p_room_id);
  end if;

  select coalesce(max(t.version), 0) + 1 into v_version from public.checklist_templates t;
  select coalesce(max(t.revision), 0) + 1 into v_revision from public.checklist_templates t where t.room_id = p_room_id;

  insert into public.checklist_templates (version, revision, room_id, items, created_by)
  values (v_version, v_revision, p_room_id, v_items, v_uid);

  insert into public.audit_log (scan_id, actor_id, action, payload)
  values (null, v_uid, 'checklist_published',
          jsonb_build_object('room_id', p_room_id, 'version', v_version, 'revision', v_revision,
                             'items', v_items, 'reset', jsonb_array_length(v_items) = 0));

  return public.get_room_checklist(p_room_id);
end;
$$;

-- ---------- get_my_rooms: each item now carries its room's effective template ----------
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
             'room', jsonb_build_object('id', r.id, 'name', r.name, 'floor', r.floor,
                                        'priority', r.priority, 'photoPath', r.photo_path),
             'windowStart', to_char(s.window_start, 'HH24:MI'),
             'windowEnd', to_char(s.window_end, 'HH24:MI'),
             'status', o.status,
             'completedScan', case when o.done_scan_id is null then null
                                   else jsonb_build_object('id', o.done_scan_id, 'scannedAt', o.done_scanned_at) end,
             'qrTokenHash', encode(extensions.digest(convert_to(r.qr_token, 'UTF8'), 'sha256'), 'hex'),
             'checklistVersion', ec.version,
             'checklistTemplate', coalesce(ec.items, '[]'::jsonb)
           )
           order by o.window_start_ts, r.name
         ), '[]'::jsonb)
    into v_items
    from public.schedule_occurrences(v_date, v_date, null, v_uid, p_now) o
    join public.cleaning_schedules s on s.id = o.schedule_id
    join public.rooms r on r.id = o.room_id
    left join lateral public.effective_checklist(r.id) ec on true;

  -- Top level: the GLOBAL template, unchanged for older clients.
  select t.version, t.items into v_version, v_checklist
    from public.checklist_templates t where t.room_id is null order by t.version desc limit 1;

  return jsonb_build_object(
    'date', v_date,
    'timezone', v_zone,
    'checklistVersion', v_version,
    'checklistTemplate', coalesce(v_checklist, '[]'::jsonb),
    'items', v_items
  );
end;
$$;

-- Kept for compatibility: the current GLOBAL template's items.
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
  return coalesce((select t.items from public.checklist_templates t where t.room_id is null order by t.version desc limit 1), '[]'::jsonb);
end;
$$;

-- ---------- record_scan: same signature; the checklist is checked in the scanned room's context ----------
create or replace function public.record_scan(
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

  -- 5) Checklist against the version the staff member used (D-37), global or this room's own (D-51).
  if not public.checklist_is_valid(p_checklist, p_checklist_version, v_room) then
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

drop function public.checklist_is_valid(jsonb, integer);

-- ---------- Grants ----------
revoke execute on function public.effective_checklist(uuid) from public, anon, authenticated;
revoke execute on function public.checklist_is_valid(jsonb, integer, uuid) from public, anon, authenticated;
revoke execute on function public.get_room_checklist(uuid) from public, anon;
revoke execute on function public.publish_room_checklist(uuid, jsonb) from public, anon;
grant execute on function public.get_room_checklist(uuid) to authenticated;
grant execute on function public.publish_room_checklist(uuid, jsonb) to authenticated;
