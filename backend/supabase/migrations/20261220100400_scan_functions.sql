-- Write path: record_scan (atomic + idempotent), sync_scans (per-item sub-transactions),
-- attach_scan_photo, regenerate_room_qr and get_my_rooms.
-- Source: DATABASE_DESIGN §5, §5.2; API_SPECIFICATION /rooms/my, /scans, /scans/sync;
-- OFFLINE_SYNC_DESIGN §7, §8, §10. Decisions D-15, D-17, D-19, D-20, D-21.
--
-- Clock note: record_scan reads now() for its time bounds and does not take a client clock.
-- A client-supplied "now" would let a staff member widen the 7-day window.

-- Records one scan and its audit entry in ONE transaction (the function call).
create or replace function public.record_scan(
  p_scan_id                uuid,
  p_qr_token               text,
  p_scanned_at             timestamptz,
  p_checklist              jsonb default null,
  p_client_clock_offset_ms integer default null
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

  -- 1) Idempotency first. A retry of a recorded scan returns 'duplicate' even after a QR rotation (D-15).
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

  -- 2) Token → room, against the history (D-15): the token must have been current at scanned_at.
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

  -- 3) Assignment (Q-11a, D-19).
  if not exists (
    select 1 from public.cleaning_schedules s
     where s.room_id = v_room and s.assigned_to = v_uid and s.is_active
  ) then
    raise exception 'ROOM_NOT_ASSIGNED' using errcode = 'P0001';
  end if;

  -- 4) Time bounds (Q-16b). Clock skew is flagged, never rejected (D-17).
  if p_scanned_at > now() + interval '5 minutes' or p_scanned_at < now() - interval '7 days' then
    raise exception 'SCANNED_AT_OUT_OF_RANGE' using errcode = 'P0001';
  end if;

  -- 5) Insert. ON CONFLICT covers two requests that both passed step 1.
  insert into public.scans (id, room_id, user_id, scanned_at, client_clock_offset_ms, checklist)
  values (p_scan_id, v_room, v_uid, p_scanned_at, p_client_clock_offset_ms, p_checklist)
  on conflict (id) do nothing
  returning * into v_scan;

  if v_scan.id is null then
    select * into v_existing from public.scans s where s.id = p_scan_id;
    if v_existing.user_id <> v_uid or v_existing.room_id <> v_room then
      raise exception 'SCAN_ID_CONFLICT' using errcode = 'P0001';
    end if;
    return jsonb_build_object('result', 'duplicate', 'scan', to_jsonb(v_existing));
  end if;

  -- 6) Audit entry in the same transaction. The trigger computes the hash.
  insert into public.audit_log (scan_id, actor_id, action, payload)
  values (
    v_scan.id, v_uid, 'scan_created',
    jsonb_build_object(
      'room_id', v_room,
      'user_id', v_uid,
      'scanned_at', v_scan.scanned_at,
      'synced_at', v_scan.synced_at,
      'clock_suspicious', v_scan.clock_suspicious,
      'checklist', v_scan.checklist
    )
  );

  return jsonb_build_object('result', 'created', 'scan', to_jsonb(v_scan));
end;
$$;

-- Batch sync: each item is its own sub-transaction. One bad item never blocks the others (G5).
-- Only domain errors (P0001) become per-item 'rejected'. Anything else is a real failure and is re-raised.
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
        (v_item ->> 'clientClockOffsetMs')::integer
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

-- Attaches a photo once. Only the scan's owner can do it. Another user's scan looks like "not found".
create or replace function public.attach_scan_photo(p_scan_id uuid, p_path text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := auth.uid();
  v_scan public.scans%rowtype;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = 'P0001';
  end if;

  select * into v_scan from public.scans s where s.id = p_scan_id for update;
  if not found or v_scan.user_id <> v_uid then
    raise exception 'SCAN_NOT_FOUND' using errcode = 'P0001';
  end if;
  if v_scan.photo_url is not null then
    raise exception 'PHOTO_ALREADY_ATTACHED' using errcode = 'P0001';
  end if;
  -- Storage path must be {userId}/{scanId}.<ext> (API_SPECIFICATION, photo upload).
  if not starts_with(p_path, v_uid::text || '/' || p_scan_id::text || '.') then
    raise exception 'VALIDATION_FAILED' using errcode = 'P0001';
  end if;

  update public.scans s set photo_url = p_path where s.id = p_scan_id
  returning * into v_scan;

  insert into public.audit_log (scan_id, actor_id, action, payload)
  values (p_scan_id, v_uid, 'photo_attached', jsonb_build_object('path', p_path));

  return to_jsonb(v_scan);
end;
$$;

-- Rotates a room's QR token (admin only). The old token is retired, not deleted (D-15).
-- clock_timestamp() keeps the validity interval non-empty even inside one transaction.
create or replace function public.regenerate_room_qr(p_room_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := auth.uid();
  v_new     text;
  v_version integer;
begin
  if v_uid is null or not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  perform 1 from public.rooms r where r.id = p_room_id for update;
  if not found then
    raise exception 'ROOM_NOT_FOUND' using errcode = 'P0001';
  end if;

  update public.room_qr_tokens t set valid_until = clock_timestamp()
   where t.room_id = p_room_id and t.valid_until is null;

  v_new := public.generate_qr_token();
  insert into public.room_qr_tokens (token, room_id, valid_from)
  values (v_new, p_room_id, clock_timestamp());

  update public.rooms r set qr_token = v_new where r.id = p_room_id;

  select count(*) into v_version from public.room_qr_tokens t where t.room_id = p_room_id;

  insert into public.audit_log (scan_id, actor_id, action, payload)
  values (null, v_uid, 'qr_regenerated', jsonb_build_object('room_id', p_room_id, 'token_version', v_version));

  return v_new;
end;
$$;

-- Staff's rooms for one date (API_SPECIFICATION GET /rooms/my). One item per schedule occurrence.
-- Staff never get the token: only its SHA-256 (D-20). checklistTemplate comes from app_settings.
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

  select a.value into v_checklist from public.app_settings a where a.key = 'checklist_items';

  return jsonb_build_object(
    'date', v_date,
    'timezone', v_zone,
    'checklistTemplate', coalesce(v_checklist, '[]'::jsonb),
    'items', v_items
  );
end;
$$;
