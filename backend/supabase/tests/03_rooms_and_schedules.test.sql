-- Rooms and schedules: admin-only writes, server-controlled token, assignee must be staff, audit on change.
-- Clients can't choose a room id (column grants), so the test captures the generated id.
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token, email_change, email_change_token_new)
values
  ('00000000-0000-0000-0000-000000000000', 'b0000000-0000-4000-8000-0000000000a0', 'authenticated', 'authenticated', 'adm-r@example.test', 'x', now(), '{}', '{"name":"Room Admin"}', now(), now(), '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'b0000000-0000-4000-8000-0000000000b1', 'authenticated', 'authenticated', 'st-r@example.test', 'x', now(), '{}', '{"name":"Room Staff"}', now(), now(), '', '', '', '');
update public.profiles set role = 'admin' where id = 'b0000000-0000-4000-8000-0000000000a0';

select set_config('request.jwt.claims', json_build_object('sub', 'b0000000-0000-4000-8000-0000000000a0', 'role', 'authenticated', 'app_role', 'admin')::text, true);
set local role authenticated;

select lives_ok(
  $$insert into public.rooms (name, floor) values ('Test Room A', 1)$$,
  'admin can create a room');
create temp table ctx (k text primary key, v text);
insert into ctx select 'room', id::text from public.rooms where name = 'Test Room A';
grant select on ctx to authenticated;

select ok(
  exists (select 1 from public.room_qr_tokens t where t.room_id = (select v::uuid from ctx where k = 'room') and t.valid_until is null),
  'creating a room records its first token as current');
select is(
  (select count(*)::int from public.audit_log where action = 'room_created' and payload ->> 'room_id' = (select v from ctx where k = 'room')),
  1, 'room creation is audited');

select lives_ok(
  $$update public.rooms set name = 'Test Room A2' where name = 'Test Room A'$$,
  'admin can rename a room');
select is(
  (select count(*)::int from public.audit_log where action = 'room_updated' and payload ->> 'room_id' = (select v from ctx where k = 'room')),
  1, 'a real room change is audited');
select lives_ok(
  $$update public.rooms set name = 'Test Room A2' where name = 'Test Room A2'$$,
  'a no-op update is allowed');
select is(
  (select count(*)::int from public.audit_log where action = 'room_updated' and payload ->> 'room_id' = (select v from ctx where k = 'room')),
  1, 'a no-op update is not audited');

select throws_ok(
  $$update public.rooms set qr_token = 'manual-token' where name = 'Test Room A2'$$,
  '42501', null, 'nobody can set qr_token directly (column grant)');

select throws_ok(
  $$insert into public.cleaning_schedules (room_id, assigned_to, frequency, window_start, window_end)
    values ((select v::uuid from ctx where k = 'room'), 'b0000000-0000-4000-8000-0000000000a0', 'daily', '08:00', '09:00')$$,
  'P0001', 'ASSIGNEE_NOT_STAFF', 'a schedule cannot be assigned to an admin');

select throws_ok(
  $$insert into public.cleaning_schedules (room_id, assigned_to, frequency, days_of_week, window_start, window_end)
    values ((select v::uuid from ctx where k = 'room'), 'b0000000-0000-4000-8000-0000000000b1', 'weekly', null, '08:00', '09:00')$$,
  '23514', null, 'a weekly schedule needs days_of_week');

select lives_ok(
  $$insert into public.cleaning_schedules (room_id, assigned_to, frequency, window_start, window_end)
    values ((select v::uuid from ctx where k = 'room'), 'b0000000-0000-4000-8000-0000000000b1', 'daily', '08:00', '09:00')$$,
  'admin can assign a daily schedule to staff');
select is(
  (select count(*)::int from public.audit_log where action = 'schedule_created' and payload ->> 'room_id' = (select v from ctx where k = 'room')),
  1, 'schedule creation is audited');

reset role;

-- Staff cannot create rooms (RLS: no insert policy for staff)
select set_config('request.jwt.claims', json_build_object('sub', 'b0000000-0000-4000-8000-0000000000b1', 'role', 'authenticated', 'app_role', 'staff')::text, true);
set local role authenticated;
select throws_ok(
  $$insert into public.rooms (name, floor) values ('Staff Room', 2)$$,
  '42501', null, 'staff cannot create a room');
select is(
  (select count(*)::int from public.rooms where name = 'Test Room A2'),
  0, 'staff cannot see admin rooms directly (they use get_my_rooms)');
reset role;

select * from finish();
rollback;
