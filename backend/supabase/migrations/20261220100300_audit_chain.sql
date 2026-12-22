-- Audit hash chain: canonical hash, insertion trigger under an advisory lock,
-- append-only guards, admin-change logging and chain verification.
-- Source: AUDIT_LOG_DESIGN §2–§5 and §7. Decisions D-18 (tamper-evident, NOT tamper-proof).

-- Canonical hash. The same function writes and verifies, so the encoding can't drift.
create or replace function public.audit_hash(
  p_prev_hash  text,
  p_id         bigint,
  p_scan_id    uuid,
  p_actor_id   uuid,
  p_action     public.audit_action,
  p_created_at timestamptz,
  p_payload    jsonb
)
returns text
language sql
stable
set search_path = ''
as $$
  select encode(
    extensions.digest(
      convert_to(
        p_prev_hash
        || '|' || p_id::text
        || '|' || coalesce(p_scan_id::text, '')
        || '|' || p_actor_id::text
        || '|' || p_action::text
        || '|' || to_char(p_created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
        || '|' || p_payload::text,
        'UTF8'
      ),
      'sha256'
    ),
    'hex'
  );
$$;

-- Serialize writers until commit, THEN assign id and prev_hash (AUDIT §3.1).
-- A rolled-back transaction frees its id, so ids are gap-free and a gap means a deletion.
create or replace function public.audit_log_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_last_id   bigint;
  v_last_hash text;
begin
  perform pg_advisory_xact_lock(hashtext('public.audit_log.chain'));

  select l.id, l.hash into v_last_id, v_last_hash
    from public.audit_log l
   order by l.id desc
   limit 1;

  new.id        := coalesce(v_last_id, 0) + 1;
  new.prev_hash := coalesce(v_last_hash, repeat('0', 64));
  new.created_at := clock_timestamp();
  new.hash      := public.audit_hash(
    new.prev_hash, new.id, new.scan_id, new.actor_id, new.action, new.created_at, new.payload
  );
  return new;
end;
$$;

create trigger audit_log_before_insert
  before insert on public.audit_log
  for each row execute function public.audit_log_before_insert();

-- Append-only guard for every role. The table owner can still disable triggers (AUDIT §7).
create or replace function public.audit_log_block_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'audit_log is append-only' using errcode = 'P0001';
end;
$$;

create trigger audit_log_block_update_delete
  before update or delete on public.audit_log
  for each row execute function public.audit_log_block_mutation();

create trigger audit_log_block_truncate
  before truncate on public.audit_log
  for each statement execute function public.audit_log_block_mutation();

-- Admin changes to rooms and schedules are logged by triggers, so no edit path can skip
-- the audit entry (Q-27b). An update that changes nothing audited writes nothing.
create or replace function public.audit_room_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED' using errcode = 'P0001';
  end if;

  if tg_op = 'INSERT' then
    insert into public.audit_log (scan_id, actor_id, action, payload)
    values (null, auth.uid(), 'room_created',
            jsonb_build_object('room_id', new.id, 'name', new.name, 'floor', new.floor, 'is_active', new.is_active));
  elsif (new.name, new.floor, new.is_active) is distinct from (old.name, old.floor, old.is_active) then
    insert into public.audit_log (scan_id, actor_id, action, payload)
    values (null, auth.uid(), 'room_updated',
            jsonb_build_object('room_id', new.id, 'name', new.name, 'floor', new.floor, 'is_active', new.is_active));
  end if;
  return new;
end;
$$;

create trigger rooms_audit_change
  after insert or update on public.rooms
  for each row execute function public.audit_room_change();

create or replace function public.audit_schedule_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payload jsonb;
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED' using errcode = 'P0001';
  end if;

  v_payload := jsonb_build_object(
    'schedule_id', new.id, 'room_id', new.room_id, 'assigned_to', new.assigned_to,
    'frequency', new.frequency, 'days_of_week', new.days_of_week,
    'window_start', new.window_start, 'window_end', new.window_end, 'is_active', new.is_active
  );

  if tg_op = 'INSERT' then
    insert into public.audit_log (scan_id, actor_id, action, payload)
    values (null, auth.uid(), 'schedule_created', v_payload);
  elsif (new.room_id, new.assigned_to, new.frequency, new.days_of_week, new.window_start, new.window_end, new.is_active)
        is distinct from
        (old.room_id, old.assigned_to, old.frequency, old.days_of_week, old.window_start, old.window_end, old.is_active) then
    insert into public.audit_log (scan_id, actor_id, action, payload)
    values (null, auth.uid(), 'schedule_updated', v_payload);
  end if;
  return new;
end;
$$;

create trigger cleaning_schedules_audit_change
  after insert or update on public.cleaning_schedules
  for each row execute function public.audit_schedule_change();

-- Verification walk (AUDIT §5). Stops at the first failure and reports its id and reason.
-- Admin only. Head values come from the last entry that verified.
create or replace function public.verify_audit_chain()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  r             record;
  v_scan        public.scans%rowtype;
  v_expected_prev text := repeat('0', 64);
  v_expected_id   bigint := 1;
  v_count       integer := 0;
  v_head_id     bigint;
  v_head_hash   text;
  v_bad_id      bigint;
  v_reason      text;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  for r in select * from public.audit_log order by id loop
    v_count := v_count + 1;

    if r.id <> v_expected_id then
      v_bad_id := r.id; v_reason := 'SEQUENCE_GAP'; exit;
    end if;
    if r.prev_hash <> v_expected_prev then
      v_bad_id := r.id; v_reason := 'PREV_HASH_MISMATCH'; exit;
    end if;
    if public.audit_hash(r.prev_hash, r.id, r.scan_id, r.actor_id, r.action, r.created_at, r.payload) <> r.hash then
      v_bad_id := r.id; v_reason := 'HASH_MISMATCH'; exit;
    end if;

    if r.action = 'scan_created' then
      select * into v_scan from public.scans s where s.id = r.scan_id;
      if not found
         or v_scan.room_id <> (r.payload ->> 'room_id')::uuid
         or v_scan.user_id <> (r.payload ->> 'user_id')::uuid
         or v_scan.scanned_at <> (r.payload ->> 'scanned_at')::timestamptz
         or coalesce(v_scan.checklist, 'null'::jsonb) <> coalesce(r.payload -> 'checklist', 'null'::jsonb) then
        v_bad_id := r.id; v_reason := 'SCAN_MISMATCH'; exit;
      end if;
    end if;

    v_expected_prev := r.hash;
    v_expected_id   := r.id + 1;
    v_head_id       := r.id;
    v_head_hash     := r.hash;
  end loop;

  if v_reason is null and exists (
    select 1 from public.scans s
     where not exists (
       select 1 from public.audit_log a where a.scan_id = s.id and a.action = 'scan_created'
     )
  ) then
    v_reason := 'SCAN_UNAUDITED';
  end if;

  return jsonb_build_object(
    'valid', v_reason is null,
    'checkedEntries', v_count,
    'headId', v_head_id,
    'headHash', v_head_hash,
    'firstInvalidId', v_bad_id,
    'reason', v_reason,
    'verifiedAt', now()
  );
end;
$$;
