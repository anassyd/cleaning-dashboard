-- Row Level Security policies, table and function grants, and the private photo bucket.
-- Source: DATABASE_DESIGN §7; SECURITY rules (deny by default, nothing to anon).
--
-- Deny by default: RLS is on for every table (core migration). With no grant or policy,
-- a role sees nothing. Column-level grants stop clients writing server-controlled fields
-- (qr_token, role, photo_url, actor ids). The RPCs do those writes instead.

-- ---------- Table grants: start from nothing for anon and authenticated ----------
revoke all on all tables in schema public from anon, authenticated;

grant select on public.profiles to authenticated;
grant update (name) on public.profiles to authenticated;

grant select on public.rooms to authenticated;
grant insert (name, floor, is_active) on public.rooms to authenticated;
grant update (name, floor, is_active) on public.rooms to authenticated;

grant select on public.room_qr_tokens to authenticated;

grant select on public.cleaning_schedules to authenticated;
grant insert (room_id, assigned_to, frequency, days_of_week, window_start, window_end, is_active)
  on public.cleaning_schedules to authenticated;
grant update (room_id, assigned_to, frequency, days_of_week, window_start, window_end, is_active)
  on public.cleaning_schedules to authenticated;

-- scans, audit_log and app_settings: read only. Writes go through SECURITY DEFINER functions.
grant select on public.scans to authenticated;
grant select on public.audit_log to authenticated;
grant select on public.app_settings to authenticated;

-- ---------- Policies ----------
-- (select auth.uid()) and (select public.is_admin()): the Supabase-recommended form.

create policy profiles_select_own_or_admin on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()));
create policy profiles_update_own_or_admin on public.profiles for update to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()))
  with check (id = (select auth.uid()) or (select public.is_admin()));

create policy rooms_admin_select on public.rooms for select to authenticated
  using ((select public.is_admin()));
create policy rooms_admin_insert on public.rooms for insert to authenticated
  with check ((select public.is_admin()));
create policy rooms_admin_update on public.rooms for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create policy room_qr_tokens_admin_select on public.room_qr_tokens for select to authenticated
  using ((select public.is_admin()));

create policy schedules_admin_select on public.cleaning_schedules for select to authenticated
  using ((select public.is_admin()));
create policy schedules_staff_select_own on public.cleaning_schedules for select to authenticated
  using (assigned_to = (select auth.uid()));
create policy schedules_admin_insert on public.cleaning_schedules for insert to authenticated
  with check ((select public.is_admin()));
create policy schedules_admin_update on public.cleaning_schedules for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create policy scans_select_own_or_admin on public.scans for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));

create policy audit_admin_select on public.audit_log for select to authenticated
  using ((select public.is_admin()));

create policy app_settings_admin_select on public.app_settings for select to authenticated
  using ((select public.is_admin()));

-- ---------- Functions: deny by default, then grant only the intended callers ----------
revoke execute on all functions in schema public from public, anon, authenticated;

-- rooms.qr_token defaults to generate_qr_token(). Column defaults run with the caller's privileges, so
-- authenticated needs execute on it. It only returns a random string.
grant execute on function public.generate_qr_token() to authenticated;

-- is_admin runs inside policies, so authenticated needs it.
grant execute on function public.is_admin() to authenticated;

-- Client-facing RPCs. Each one checks its caller internally.
grant execute on function public.get_my_rooms(date, timestamptz) to authenticated;
grant execute on function public.schedule_occurrences(date, date, uuid, uuid, timestamptz) to authenticated;
grant execute on function public.record_scan(uuid, text, timestamptz, jsonb, integer) to authenticated;
grant execute on function public.sync_scans(jsonb) to authenticated;
grant execute on function public.attach_scan_photo(uuid, text) to authenticated;
grant execute on function public.regenerate_room_qr(uuid) to authenticated;
grant execute on function public.verify_audit_chain() to authenticated;

-- ---------- Private photo bucket (SECURITY §6) ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('scan-photos', 'scan-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Objects live at {userId}/{scanId}.<ext>. A user writes and reads only their own folder.
-- Admins read everything. No update or delete policy, so photos are immutable (D-21).
create policy photos_insert_own on storage.objects for insert to authenticated
  with check (bucket_id = 'scan-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy photos_select_own_or_admin on storage.objects for select to authenticated
  using (bucket_id = 'scan-photos'
         and ((storage.foldername(name))[1] = (select auth.uid())::text or (select public.is_admin())));
