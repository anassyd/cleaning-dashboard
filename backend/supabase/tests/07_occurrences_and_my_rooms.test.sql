-- Occurrence statuses (done / due / overdue / missed), staff isolation, and get_my_rooms shape.
-- p_now is fixed, so the statuses are deterministic. Facility time zone: Africa/Cairo (UTC+2 in December).
begin;
create extension if not exists pgtap with schema extensions;
select plan(17);

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token, email_change, email_change_token_new)
values
  ('00000000-0000-0000-0000-000000000000', 'b0000000-0000-4000-8000-0000000000a0', 'authenticated', 'authenticated', 'adm-o@example.test', 'x', now(), '{}', '{"name":"Occ Admin"}', now(), now(), '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'b0000000-0000-4000-8000-0000000000b1', 'authenticated', 'authenticated', 'st1-o@example.test', 'x', now(), '{}', '{"name":"Occ Staff 1"}', now(), now(), '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'b0000000-0000-4000-8000-0000000000b2', 'authenticated', 'authenticated', 'st2-o@example.test', 'x', now(), '{}', '{"name":"Occ Staff 2"}', now(), now(), '', '', '', '');
update public.profiles set role = 'admin' where id = 'b0000000-0000-4000-8000-0000000000a0';

select set_config('request.jwt.claims', json_build_object('sub', 'b0000000-0000-4000-8000-0000000000a0', 'role', 'authenticated', 'app_role', 'admin')::text, true);
insert into public.rooms (id, name, floor) values ('e0000000-0000-4000-8000-000000000001', 'Status Room', 4);
-- Schedule 1: daily 08:00–09:00 Cairo. Schedule 2: daily 11:00–12:00 Cairo. Both created 2026-12-01.
insert into public.cleaning_schedules (id, room_id, assigned_to, frequency, window_start, window_end, created_at, updated_at)
values
  ('e1000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-0000000000b1', 'daily', '08:00', '09:00', '2026-12-01', '2026-12-01'),
  ('e1000000-0000-4000-8000-000000000002', 'e0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-0000000000b1', 'daily', '11:00', '12:00', '2026-12-01', '2026-12-01');
-- Scans (no audit needed for status): on time on 12-19 at 08:30 Cairo; late on 12-18 at 10:00 Cairo.
insert into public.scans (id, room_id, user_id, scanned_at, synced_at) values
  ('e2000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-0000000000b1', '2026-12-19 08:30:00+02', '2026-12-19 08:31:00+02'),
  ('e2000000-0000-4000-8000-000000000002', 'e0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-0000000000b1', '2026-12-18 10:00:00+02', '2026-12-18 10:01:00+02');

-- Fixed clock: 2026-12-20 10:00 UTC = 12:00 Cairo.
create temp table occ on commit drop as
select * from public.schedule_occurrences('2026-12-18', '2026-12-20', 'e0000000-0000-4000-8000-000000000001', null, '2026-12-20 10:00:00+00');

select is((select count(*)::int from occ), 6, 'two schedules over three days give six occurrences');
select is((select status from occ where schedule_id = 'e1000000-0000-4000-8000-000000000001' and occurrence_date = '2026-12-18'), 'missed',
  'a past window with no scan is missed');
select is((select late_scan_id from occ where schedule_id = 'e1000000-0000-4000-8000-000000000001' and occurrence_date = '2026-12-18'),
  'e2000000-0000-4000-8000-000000000002'::uuid, 'a scan after the window is reported as the late scan');
select is((select status from occ where schedule_id = 'e1000000-0000-4000-8000-000000000001' and occurrence_date = '2026-12-19'), 'done',
  'a scan inside the window makes the occurrence done');
select is((select done_scan_id from occ where schedule_id = 'e1000000-0000-4000-8000-000000000001' and occurrence_date = '2026-12-19'),
  'e2000000-0000-4000-8000-000000000001'::uuid, 'the done occurrence points at its scan');
select is((select status from occ where schedule_id = 'e1000000-0000-4000-8000-000000000001' and occurrence_date = '2026-12-20'), 'overdue',
  'today, window ended and not done, is overdue');
select is((select status from occ where schedule_id = 'e1000000-0000-4000-8000-000000000002' and occurrence_date = '2026-12-20'), 'due',
  'today, window still open at the boundary, is due');
select is((select status from occ where schedule_id = 'e1000000-0000-4000-8000-000000000002' and occurrence_date = '2026-12-19'), 'missed',
  'a schedule with no scan on a past day is missed');

-- Staff isolation: a staff member can't read another staff member's occurrences.
select set_config('request.jwt.claims', json_build_object('sub', 'b0000000-0000-4000-8000-0000000000b2', 'role', 'authenticated', 'app_role', 'staff')::text, true);
set local role authenticated;
select throws_ok(
  $$select * from public.schedule_occurrences('2026-12-20', '2026-12-20', null, 'b0000000-0000-4000-8000-0000000000b1', '2026-12-20 10:00:00+00')$$,
  'P0001', 'FORBIDDEN', 'staff cannot read another staff member''s occurrences');
select is((select count(*)::int from public.schedule_occurrences('2026-12-20', '2026-12-20', null, 'b0000000-0000-4000-8000-0000000000b2', '2026-12-20 10:00:00+00')),
  0, 'a staff member with no schedules sees no occurrences');
reset role;

-- get_my_rooms for the assigned staff member.
select set_config('request.jwt.claims', json_build_object('sub', 'b0000000-0000-4000-8000-0000000000b1', 'role', 'authenticated', 'app_role', 'staff')::text, true);
set local role authenticated;
create temp table my_rooms on commit drop as
select public.get_my_rooms('2026-12-20', '2026-12-20 10:00:00+00') as j;
reset role;

select is(jsonb_array_length((select j -> 'items' from my_rooms)), 2, 'get_my_rooms returns one item per occurrence today');
select is((select j ->> 'date' from my_rooms), '2026-12-20', 'get_my_rooms echoes the date');
select is(jsonb_array_length((select j -> 'checklistTemplate' from my_rooms)), 4, 'the checklist template comes from app_settings');
select is((select i ->> 'status' from my_rooms, jsonb_array_elements(j -> 'items') i where i ->> 'scheduleId' = 'e1000000-0000-4000-8000-000000000001'),
  'overdue', 'get_my_rooms reports the same status');
select is((select encode(extensions.digest(convert_to(qr_token, 'UTF8'), 'sha256'), 'hex') from public.rooms where id = 'e0000000-0000-4000-8000-000000000001'),
  (select i ->> 'qrTokenHash' from my_rooms, jsonb_array_elements(j -> 'items') i limit 1),
  'staff receive the SHA-256 of the token, not the token');
select ok(
  (select position((select qr_token from public.rooms where id = 'e0000000-0000-4000-8000-000000000001') in (select j::text from my_rooms)) = 0),
  'the raw token does not appear anywhere in the response');

-- Admin cannot call get_my_rooms.
select set_config('request.jwt.claims', json_build_object('sub', 'b0000000-0000-4000-8000-0000000000a0', 'role', 'authenticated', 'app_role', 'admin')::text, true);
set local role authenticated;
select throws_ok($$select public.get_my_rooms('2026-12-20', '2026-12-20 10:00:00+00')$$, 'P0001', 'FORBIDDEN', 'an admin cannot call get_my_rooms');
reset role;

select * from finish();
rollback;
