-- Rooms, QR token history, schedule rules, timestamps and occurrence statuses.
-- Source: DATABASE_DESIGN §3.2–3.3, §6; OFFLINE_SYNC_DESIGN §10 (D-12, D-13, D-15, D-19).

-- Every room starts with a token row (valid from creation). See D-15.
create or replace function public.rooms_record_initial_token()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.room_qr_tokens (token, room_id, valid_from)
  values (new.qr_token, new.id, clock_timestamp());
  return new;
end;
$$;

create trigger rooms_record_initial_token
  after insert on public.rooms
  for each row execute function public.rooms_record_initial_token();

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger rooms_touch_updated_at before update on public.rooms
  for each row execute function public.touch_updated_at();
create trigger cleaning_schedules_touch_updated_at before update on public.cleaning_schedules
  for each row execute function public.touch_updated_at();
create trigger profiles_touch_updated_at before update on public.profiles
  for each row execute function public.touch_updated_at();

-- A schedule can only be assigned to a staff member (the CHECK can't look at profiles).
create or replace function public.cleaning_schedules_check_assignee()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.profiles p where p.id = new.assigned_to and p.role = 'staff'
  ) then
    raise exception 'ASSIGNEE_NOT_STAFF' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger cleaning_schedules_check_assignee
  before insert or update of assigned_to on public.cleaning_schedules
  for each row execute function public.cleaning_schedules_check_assignee();

-- Facility time zone, stored in app_settings (Q-10d). Defaults to Africa/Cairo.
create or replace function public.app_timezone()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select s.value #>> '{}' from public.app_settings s where s.key = 'app_timezone'),
    'Africa/Cairo'
  );
$$;

-- Occurrences of active schedules in [p_from, p_to] with their status (DATABASE §6).
--   done    : a scan of the room inside the window (any staff assigned to the room, Q-16a)
--   due     : not done, and the window has not ended yet (or the day is in the future)
--   overdue : not done, today, window ended
--   missed  : not done, a past day
-- late_scan_id: the first scan after the window and before the next facility day (Q-16c).
-- The function is SECURITY DEFINER because "done" needs every scan of the room, which RLS hides
-- from staff. The guard below limits staff to their own schedules.
create or replace function public.schedule_occurrences(
  p_from   date,
  p_to     date,
  p_room   uuid default null,
  p_user   uuid default null,
  p_now    timestamptz default now()
)
returns table (
  schedule_id      uuid,
  room_id          uuid,
  assigned_to      uuid,
  occurrence_date  date,
  window_start_ts  timestamptz,
  window_end_ts    timestamptz,
  status           text,
  done_scan_id     uuid,
  done_scanned_at  timestamptz,
  late_scan_id     uuid
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_zone  text := public.app_timezone();
  v_today date := (p_now at time zone public.app_timezone())::date;
begin
  if not public.is_admin() and (p_user is null or p_user is distinct from auth.uid()) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  return query
  with occ as (
    select s.id as sid,
           s.room_id as rid,
           s.assigned_to as aid,
           g.d::date as od,
           ((g.d::date + s.window_start) at time zone v_zone) as wstart,
           ((g.d::date + s.window_end) at time zone v_zone) as wend
      from public.cleaning_schedules s
      join public.rooms r on r.id = s.room_id and r.is_active
      cross join lateral generate_series(
        greatest(p_from, (s.created_at at time zone v_zone)::date),
        p_to,
        interval '1 day'
      ) as g(d)
     where s.is_active
       and (p_room is null or s.room_id = p_room)
       and (p_user is null or s.assigned_to = p_user)
       and (s.frequency = 'daily' or extract(isodow from g.d)::smallint = any (s.days_of_week))
  ),
  hits as (
    select o.sid, o.rid, o.aid, o.od, o.wstart, o.wend,
           d.id as did, d.scanned_at as dat, l.id as lid
      from occ o
      left join lateral (
        select sc.id, sc.scanned_at
          from public.scans sc
         where sc.room_id = o.rid
           and sc.scanned_at between o.wstart and o.wend
         order by sc.scanned_at
         limit 1
      ) d on true
      left join lateral (
        select sc.id
          from public.scans sc
         where d.id is null
           and sc.room_id = o.rid
           and sc.scanned_at > o.wend
           and sc.scanned_at < ((o.od + 1)::timestamp at time zone v_zone)
         order by sc.scanned_at
         limit 1
      ) l on true
  )
  select h.sid, h.rid, h.aid, h.od, h.wstart, h.wend,
         case
           when h.did is not null then 'done'
           when h.od > v_today then 'due'
           when h.od = v_today and p_now <= h.wend then 'due'
           when h.od = v_today then 'overdue'
           else 'missed'
         end,
         h.did, h.dat, h.lid
    from hits h
   order by h.wstart, h.sid;
end;
$$;

create trigger app_settings_touch_updated_at before update on public.app_settings
  for each row execute function public.touch_updated_at();
