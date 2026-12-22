-- Room priority and room photo (display only).
-- Source: DECISIONS D-44 (owner request from the reference design, 2026-12-21).
--
-- Neither attribute changes any business rule: scheduling, statuses, overdue/missed and scans
-- ignore them. Priority is a label admins set. The photo is an admin-uploaded picture of the room,
-- stored in a PRIVATE bucket and only ever read through short-lived signed URLs made by the API with
-- the caller's JWT (so the storage policies below apply).

-- ---------- Columns ----------
alter table public.rooms
  add column if not exists priority text not null default 'medium',
  add column if not exists photo_path text null;

alter table public.rooms drop constraint if exists rooms_priority_check;
alter table public.rooms add constraint rooms_priority_check check (priority in ('high', 'medium', 'low'));

-- The storage path is server-controlled (like scans.photo_url): only set_room_photo writes it.
alter table public.rooms drop constraint if exists rooms_photo_path_check;
alter table public.rooms add constraint rooms_photo_path_check
  check (photo_path is null or char_length(photo_path) between 1 and 200);

-- Admins set the priority through the normal room insert/update (RLS: admin only).
grant insert (priority) on public.rooms to authenticated;
grant update (priority) on public.rooms to authenticated;

-- ---------- Private bucket ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('room-photos', 'room-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Objects live at {roomId}/{random uuid}.<ext>. Admins write, read and delete.
-- Staff read only the photos of rooms they have an ACTIVE schedule for (what GET /rooms/my shows).
-- Policies are bucket-scoped, so they never widen access to scan-photos.
drop policy if exists room_photos_insert_admin on storage.objects;
create policy room_photos_insert_admin on storage.objects for insert to authenticated
  with check (bucket_id = 'room-photos' and (select public.is_admin()));

drop policy if exists room_photos_delete_admin on storage.objects;
create policy room_photos_delete_admin on storage.objects for delete to authenticated
  using (bucket_id = 'room-photos' and (select public.is_admin()));

drop policy if exists room_photos_select_admin_or_assigned on storage.objects;
create policy room_photos_select_admin_or_assigned on storage.objects for select to authenticated
  using (
    bucket_id = 'room-photos'
    and (
      (select public.is_admin())
      or exists (
        select 1
          from public.cleaning_schedules cs
         where cs.room_id::text = (storage.foldername(storage.objects.name))[1]
           and cs.assigned_to = (select auth.uid())
           and cs.is_active
      )
    )
  );

-- ---------- set_room_photo: link (or unlink) a room's photo ----------
-- Admin only. p_path NULL (or omitted) removes the photo. A non-NULL path must be {roomId}/{uuid}.<jpg|png|webp>
-- and the object must already exist in room-photos (no linking of arbitrary or foreign paths).
-- Returns the PREVIOUS path, so the API can delete the replaced object. The audit entry comes from
-- the rooms audit trigger (room_updated), in the same transaction.
create or replace function public.set_room_photo(p_room_id uuid, p_path text default null)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_old text;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  select r.photo_path into v_old from public.rooms r where r.id = p_room_id for update;
  if not found then
    raise exception 'ROOM_NOT_FOUND' using errcode = 'P0001';
  end if;

  if p_path is not null then
    if p_path !~ ('^' || p_room_id::text
                  || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$') then
      raise exception 'VALIDATION_FAILED' using errcode = 'P0001', detail = 'invalid room photo path';
    end if;
    if not exists (select 1 from storage.objects o where o.bucket_id = 'room-photos' and o.name = p_path) then
      raise exception 'VALIDATION_FAILED' using errcode = 'P0001', detail = 'room photo object not found';
    end if;
  end if;

  update public.rooms r set photo_path = p_path where r.id = p_room_id;
  return v_old;
end;
$$;

revoke execute on function public.set_room_photo(uuid, text) from public, anon;
grant execute on function public.set_room_photo(uuid, text) to authenticated;

-- ---------- Audit: room changes now include priority and photo changes ----------
-- Same action (room_updated) so the audit enum and its clients don't change. The payload says
-- whether a photo was set or removed. The storage path stays inside the database.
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
            jsonb_build_object('room_id', new.id, 'name', new.name, 'floor', new.floor, 'is_active', new.is_active,
                               'priority', new.priority, 'has_photo', new.photo_path is not null));
  elsif (new.name, new.floor, new.is_active, new.priority, new.photo_path)
        is distinct from (old.name, old.floor, old.is_active, old.priority, old.photo_path) then
    insert into public.audit_log (scan_id, actor_id, action, payload)
    values (null, auth.uid(), 'room_updated',
            jsonb_build_object('room_id', new.id, 'name', new.name, 'floor', new.floor, 'is_active', new.is_active,
                               'priority', new.priority, 'has_photo', new.photo_path is not null)
            || case
                 when new.photo_path is not distinct from old.photo_path then '{}'::jsonb
                 when new.photo_path is null then jsonb_build_object('photo_change', 'removed')
                 else jsonb_build_object('photo_change', 'set')
               end);
  end if;
  return new;
end;
$$;

revoke execute on function public.audit_room_change() from public, anon, authenticated;

-- ---------- get_my_rooms: same signature, the room now carries priority and its photo path ----------
-- photoPath is a storage PATH for the API to sign with the caller's JWT. It never leaves the API.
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

revoke execute on function public.get_my_rooms(date, timestamptz) from public, anon;
grant execute on function public.get_my_rooms(date, timestamptz) to authenticated;
