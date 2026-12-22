-- P2 support: read functions the API needs, an atomic schedule replacement, and a narrow
-- Storage delete policy for orphaned photo uploads.
-- Source: API_SPECIFICATION §4–§6, DATABASE §5, DECISIONS D-12 (Q-10e), D-21, D-33…D-35.
--
-- Why SQL functions for reads: staff can't read `rooms` or other users' scans under RLS, yet the
-- Scan shape needs the room name, the user name and withinWindow. The functions below check the
-- caller themselves (own rows for staff, everything for admin) and return only the API shape.
-- Nothing here is callable by `anon`.

-- ---------- Internal: one scan in the API shape ----------
-- Not granted to any client role. The photo is returned as a storage PATH. The API signs it.
-- withinWindow: a schedule of the room applied at that moment (daily, or the weekday matches), the
-- local time was inside its window, and the schedule existed and was still in force (D-12 keeps
-- replaced schedules inactive, with updated_at at the replacement time).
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

-- ---------- One scan, if the caller may see it ----------
create or replace function public.get_scan(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := auth.uid();
  v_role text := auth.jwt() ->> 'app_role';
begin
  if v_uid is null or (v_role is distinct from 'staff' and v_role is distinct from 'admin') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  if not exists (
    select 1 from public.scans s
     where s.id = p_id and (v_role = 'admin' or s.user_id = v_uid)
  ) then
    return null;   -- not found, or not visible: the caller can't tell which
  end if;

  return public.scan_to_json(p_id);
end;
$$;

-- ---------- Several scans at once (sync responses), only those the caller may see ----------
create or replace function public.get_scans(p_ids uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := auth.uid();
  v_role text := auth.jwt() ->> 'app_role';
begin
  if v_uid is null or (v_role is distinct from 'staff' and v_role is distinct from 'admin') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if coalesce(array_length(p_ids, 1), 0) > 100 then
    raise exception 'VALIDATION_FAILED' using errcode = 'P0001';
  end if;

  return (
    select coalesce(jsonb_agg(public.scan_to_json(s.id) order by s.scanned_at, s.id), '[]'::jsonb)
      from public.scans s
     where s.id = any (p_ids)
       and (v_role = 'admin' or s.user_id = v_uid)
  );
end;
$$;

-- ---------- Checklist template (D-16), readable by staff and admins ----------
-- Staff can't read app_settings directly. The API uses this to check checklist keys.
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
  return coalesce((select a.value from public.app_settings a where a.key = 'checklist_items'), '[]'::jsonb);
end;
$$;

-- ---------- Scan list: staff see only their own, admins see everyone ----------
-- Period filter: inclusive dates in the facility time zone. Newest first (scanned_at desc, id desc).
create or replace function public.list_scans(
  p_user      uuid default null,
  p_room      uuid default null,
  p_from      date default null,
  p_to        date default null,
  p_page      integer default 1,
  p_page_size integer default 20
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := auth.uid();
  v_role  text := auth.jwt() ->> 'app_role';
  v_zone  text := public.app_timezone();
  v_user  uuid;
  v_from  timestamptz;
  v_to    timestamptz;
  v_size  integer := least(greatest(coalesce(p_page_size, 20), 1), 100);
  v_off   integer := (greatest(coalesce(p_page, 1), 1) - 1) * least(greatest(coalesce(p_page_size, 20), 1), 100);
  v_total bigint;
  v_items jsonb;
begin
  if v_uid is null or (v_role is distinct from 'staff' and v_role is distinct from 'admin') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  v_user := case when v_role = 'admin' then p_user else v_uid end;
  v_from := case when p_from is null then null else p_from::timestamp at time zone v_zone end;
  v_to   := case when p_to is null then null else (p_to + 1)::timestamp at time zone v_zone end;

  select count(*) into v_total
    from public.scans s
   where (v_user is null or s.user_id = v_user)
     and (p_room is null or s.room_id = p_room)
     and (v_from is null or s.scanned_at >= v_from)
     and (v_to is null or s.scanned_at < v_to);

  select coalesce(jsonb_agg(public.scan_to_json(x.id) order by x.scanned_at desc, x.id desc), '[]'::jsonb)
    into v_items
    from (
      select s.id, s.scanned_at
        from public.scans s
       where (v_user is null or s.user_id = v_user)
         and (p_room is null or s.room_id = p_room)
         and (v_from is null or s.scanned_at >= v_from)
         and (v_to is null or s.scanned_at < v_to)
       order by s.scanned_at desc, s.id desc
       limit v_size offset v_off
    ) x;

  return jsonb_build_object('items', v_items, 'total', v_total);
end;
$$;

-- ---------- Staff directory (admin only). Emails live in auth.users ----------
create or replace function public.list_staff(p_search text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  return (
    select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'email', u.email) order by p.name, p.id), '[]'::jsonb)
      from public.profiles p
      join auth.users u on u.id = p.id
     where p.role = 'staff'
       and (nullif(btrim(p_search), '') is null
            or position(lower(btrim(p_search)) in lower(p.name)) > 0
            or position(lower(btrim(p_search)) in lower(u.email)) > 0)
  );
end;
$$;

-- ---------- Audit list (admin only), with the actor and the room resolved ----------
-- The room comes from the scan, or from the payload for room, schedule and QR entries.
create or replace function public.list_audit(
  p_room      uuid default null,
  p_user      uuid default null,
  p_from      date default null,
  p_to        date default null,
  p_action    public.audit_action default null,
  p_page      integer default 1,
  p_page_size integer default 20
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_zone  text := public.app_timezone();
  v_from  timestamptz;
  v_to    timestamptz;
  v_size  integer := least(greatest(coalesce(p_page_size, 20), 1), 100);
  v_off   integer := (greatest(coalesce(p_page, 1), 1) - 1) * least(greatest(coalesce(p_page_size, 20), 1), 100);
  v_total bigint;
  v_items jsonb;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  v_from := case when p_from is null then null else p_from::timestamp at time zone v_zone end;
  v_to   := case when p_to is null then null else (p_to + 1)::timestamp at time zone v_zone end;

  with base as (
    select a.id, a.action, a.actor_id, a.scan_id, a.created_at, a.prev_hash, a.hash,
           coalesce(sc.room_id, nullif(a.payload ->> 'room_id', '')::uuid) as room_eff
      from public.audit_log a
      left join public.scans sc on sc.id = a.scan_id
     where (p_user is null or a.actor_id = p_user)
       and (p_action is null or a.action = p_action)
       and (v_from is null or a.created_at >= v_from)
       and (v_to is null or a.created_at < v_to)
  ),
  filtered as (
    select * from base where p_room is null or room_eff = p_room
  ),
  page as (
    select * from filtered order by id desc limit v_size offset v_off
  )
  select
    (select count(*) from filtered),
    coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', x.id,
               'action', x.action,
               'actor', jsonb_build_object('id', pr.id, 'name', pr.name),
               'scanId', x.scan_id,
               'room', case when r.id is null then null else jsonb_build_object('id', r.id, 'name', r.name) end,
               'createdAt', x.created_at,
               'prevHash', x.prev_hash,
               'hash', x.hash
             ) order by x.id desc)
        from page x
        join public.profiles pr on pr.id = x.actor_id
        left join public.rooms r on r.id = x.room_eff
    ), '[]'::jsonb)
  into v_total, v_items;

  return jsonb_build_object('items', v_items, 'total', v_total);
end;
$$;

-- ---------- Schedule change that keeps history correct (D-12, Q-10e) ----------
-- Changing the window, frequency, days or assignee deactivates the old schedule and creates a new
-- one, in ONE transaction. SECURITY INVOKER on purpose: RLS and the column grants decide who may do it,
-- and the audit triggers record the admin as the actor. Returns the new id, or NULL if the schedule
-- isn't visible to the caller.
create or replace function public.replace_schedule(
  p_id           uuid,
  p_assigned_to  uuid,
  p_frequency    public.schedule_frequency,
  p_days_of_week smallint[],
  p_window_start time,
  p_window_end   time,
  p_is_active    boolean default true
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_old public.cleaning_schedules%rowtype;
  v_new uuid;
begin
  select * into v_old from public.cleaning_schedules cs where cs.id = p_id for update;
  if not found then
    return null;
  end if;

  update public.cleaning_schedules cs set is_active = false where cs.id = p_id;

  insert into public.cleaning_schedules (room_id, assigned_to, frequency, days_of_week, window_start, window_end, is_active)
  values (v_old.room_id, p_assigned_to, p_frequency, p_days_of_week, p_window_start, p_window_end, p_is_active)
  returning id into v_new;

  return v_new;
end;
$$;

-- ---------- Grants: deny by default, then only the intended callers ----------
revoke execute on function public.scan_to_json(uuid) from public, anon, authenticated;
revoke execute on function public.get_scan(uuid) from public, anon;
revoke execute on function public.list_scans(uuid, uuid, date, date, integer, integer) from public, anon;
revoke execute on function public.list_staff(text) from public, anon;
revoke execute on function public.get_scans(uuid[]) from public, anon;
revoke execute on function public.get_checklist_template() from public, anon;
revoke execute on function public.list_audit(uuid, uuid, date, date, public.audit_action, integer, integer) from public, anon;
revoke execute on function public.replace_schedule(uuid, uuid, public.schedule_frequency, smallint[], time, time, boolean) from public, anon;

grant execute on function public.get_scan(uuid) to authenticated;
grant execute on function public.list_scans(uuid, uuid, date, date, integer, integer) to authenticated;
grant execute on function public.list_staff(text) to authenticated;
grant execute on function public.get_scans(uuid[]) to authenticated;
grant execute on function public.get_checklist_template() to authenticated;
grant execute on function public.list_audit(uuid, uuid, date, date, public.audit_action, integer, integer) to authenticated;
grant execute on function public.replace_schedule(uuid, uuid, public.schedule_frequency, smallint[], time, time, boolean) to authenticated;

-- ---------- Storage: let an owner delete an UNATTACHED upload ----------
-- The upload route stores the photo first, then links it with attach_scan_photo. If linking fails the
-- route must remove the object it just created. Photos stay immutable (D-21): this policy never
-- matches an object that a scan already points to.
create policy photos_delete_unattached_own on storage.objects for delete to authenticated
  using (
    bucket_id = 'scan-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and not exists (select 1 from public.scans s where s.photo_url = storage.objects.name)
  );
