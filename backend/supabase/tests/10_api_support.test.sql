-- P2 support functions: get_scan, list_scans, list_staff, list_audit, replace_schedule,
-- plus the narrow Storage delete policy. Fixed dates, so withinWindow is deterministic.
begin;
create extension if not exists pgtap with schema extensions;
select plan(40);

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token, email_change, email_change_token_new)
values
  ('00000000-0000-0000-0000-000000000000', 'b0000000-0000-4000-8000-0000000000a0', 'authenticated', 'authenticated', 'adm-api@example.test', 'x', now(), '{}', '{"name":"Api Admin"}', now(), now(), '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'b0000000-0000-4000-8000-0000000000b1', 'authenticated', 'authenticated', 'st1-api@example.test', 'x', now(), '{}', '{"name":"Zed Api Staff One"}', now(), now(), '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'b0000000-0000-4000-8000-0000000000b2', 'authenticated', 'authenticated', 'st2-api@example.test', 'x', now(), '{}', '{"name":"Zed Api Staff Two"}', now(), now(), '', '', '', '');
update public.profiles set role = 'admin' where id = 'b0000000-0000-4000-8000-0000000000a0';

select set_config('request.jwt.claims', json_build_object('sub', 'b0000000-0000-4000-8000-0000000000a0', 'role', 'authenticated', 'app_role', 'admin')::text, true);
insert into public.rooms (id, name, floor) values ('a1000000-0000-4000-8000-000000000001', 'Api Room', 7);
insert into public.cleaning_schedules (id, room_id, assigned_to, frequency, window_start, window_end, created_at, updated_at)
values ('a2000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-0000000000b1', 'daily', '08:00', '09:00', '2026-12-01', '2026-12-01');
insert into public.scans (id, room_id, user_id, scanned_at, synced_at, checklist) values
  ('a3000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-0000000000b1', '2026-12-19 08:30:00+02', '2026-12-19 08:31:00+02', '[{"key":"floor_mopped","label":"Floor mopped","checked":true}]'),
  ('a3000000-0000-4000-8000-000000000002', 'a1000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-0000000000b1', '2026-12-19 11:00:00+02', '2026-12-19 11:01:00+02', null),
  ('a3000000-0000-4000-8000-000000000003', 'a1000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-0000000000b2', '2026-12-18 08:15:00+02', '2026-12-18 08:16:00+02', null);
insert into public.audit_log (scan_id, actor_id, action, payload)
values ('a3000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-0000000000b1', 'photo_attached', '{"path":"x"}');

-- ---------- scan_to_json is internal ----------
select ok(not has_function_privilege('authenticated', 'public.scan_to_json(uuid)', 'EXECUTE'), 'scan_to_json is not callable by clients');
select ok(not has_function_privilege('anon', 'public.list_scans(uuid,uuid,date,date,integer,integer)', 'EXECUTE'), 'anon cannot list scans');

-- ---------- get_scan ----------
select set_config('request.jwt.claims', json_build_object('sub', 'b0000000-0000-4000-8000-0000000000b1', 'role', 'authenticated', 'app_role', 'staff')::text, true);
set local role authenticated;
select is(public.get_scan('a3000000-0000-4000-8000-000000000001') ->> 'id', 'a3000000-0000-4000-8000-000000000001', 'the owner sees their scan');
select is(public.get_scan('a3000000-0000-4000-8000-000000000001') -> 'room' ->> 'name', 'Api Room', 'the scan carries the room name, though staff cannot read rooms');
select is((public.get_scan('a3000000-0000-4000-8000-000000000001') ->> 'withinWindow')::boolean, true, '08:30 Cairo is inside 08:00–09:00');
select is((public.get_scan('a3000000-0000-4000-8000-000000000002') ->> 'withinWindow')::boolean, false, '11:00 Cairo is outside the window');
select is(public.get_scan('a3000000-0000-4000-8000-000000000003'), null, 'another staff member''s scan is invisible (null, not an error)');
select ok(not (public.get_scan('a3000000-0000-4000-8000-000000000001') ? 'photo_url'), 'the raw column name is not exposed');
reset role;

select set_config('request.jwt.claims', json_build_object('sub', 'b0000000-0000-4000-8000-0000000000a0', 'role', 'authenticated', 'app_role', 'admin')::text, true);
set local role authenticated;
select is(public.get_scan('a3000000-0000-4000-8000-000000000003') ->> 'id', 'a3000000-0000-4000-8000-000000000003', 'an admin sees any scan');
reset role;

-- ---------- list_scans ----------
select set_config('request.jwt.claims', json_build_object('sub', 'b0000000-0000-4000-8000-0000000000b1', 'role', 'authenticated', 'app_role', 'staff')::text, true);
set local role authenticated;
select is((public.list_scans('b0000000-0000-4000-8000-0000000000b2', null, null, null, 1, 20) ->> 'total')::int, 2,
  'a staff member asking for someone else still gets only their own scans');
select is(public.list_scans(null, null, null, null, 1, 1) -> 'items' -> 0 ->> 'id', 'a3000000-0000-4000-8000-000000000002',
  'newest first, and page size 1 returns one item');
select is(jsonb_array_length(public.list_scans(null, null, null, null, 2, 1) -> 'items'), 1, 'page 2 returns the next item');
select is((public.list_scans(null, null, '2026-12-20', '2026-12-20', 1, 20) ->> 'total')::int, 0, 'the date filter excludes other days');
reset role;

select set_config('request.jwt.claims', json_build_object('sub', 'b0000000-0000-4000-8000-0000000000a0', 'role', 'authenticated', 'app_role', 'admin')::text, true);
set local role authenticated;
select is((public.list_scans(null, 'a1000000-0000-4000-8000-000000000001', null, null, 1, 20) ->> 'total')::int, 3, 'an admin filters by room across users');
select is((public.list_scans('b0000000-0000-4000-8000-0000000000b2', 'a1000000-0000-4000-8000-000000000001', null, null, 1, 20) ->> 'total')::int, 1, 'an admin filters by staff');
select is((public.list_scans(null, 'a1000000-0000-4000-8000-000000000001', '2026-12-18', '2026-12-18', 1, 20) ->> 'total')::int, 1,
  'inclusive facility-day bounds: 2026-12-18 holds exactly one scan');
select is(jsonb_array_length(public.list_scans(null, null, null, null, 1, 500) -> 'items') <= 100, true, 'the page size is capped at 100');

-- ---------- list_staff ----------
select ok(
  (select bool_and(e ? 'email') from jsonb_array_elements(public.list_staff('Zed Api')) e),
  'an admin gets staff emails');
select is(jsonb_array_length(public.list_staff('Zed Api')), 2, 'search matches by name');
select is(jsonb_array_length(public.list_staff('st2-api@')), 1, 'search matches by email');
select is(
  (select count(*)::int from jsonb_array_elements(public.list_staff(null)) e where e ->> 'id' = 'b0000000-0000-4000-8000-0000000000a0'),
  0, 'admins are not listed as staff');

-- ---------- list_audit ----------
select ok((public.list_audit('a1000000-0000-4000-8000-000000000001', null, null, null, null, 1, 50) ->> 'total')::int >= 3,
  'room filter returns the room, schedule and photo entries');
select ok(
  exists (select 1 from jsonb_array_elements(public.list_audit('a1000000-0000-4000-8000-000000000001', null, null, null, 'photo_attached', 1, 50) -> 'items') i
           where i -> 'room' ->> 'name' = 'Api Room'),
  'a photo entry resolves its room through the scan');
select is(public.list_audit(null, null, null, null, 'room_created', 1, 1) -> 'items' -> 0 -> 'actor' ->> 'name', 'Api Admin',
  'entries carry the actor name');
reset role;

-- ---------- Staff are refused ----------
select set_config('request.jwt.claims', json_build_object('sub', 'b0000000-0000-4000-8000-0000000000b1', 'role', 'authenticated', 'app_role', 'staff')::text, true);
set local role authenticated;
select throws_ok($$select public.list_staff(null)$$, 'P0001', 'FORBIDDEN', 'staff cannot list staff');
select throws_ok($$select public.list_audit(null, null, null, null, null, 1, 20)$$, 'P0001', 'FORBIDDEN', 'staff cannot list the audit log');
select is(
  public.replace_schedule('a2000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-0000000000b1', 'daily', null, '10:00', '11:00', true),
  null, 'staff cannot replace a schedule, even their own (RLS hides it for update)');
reset role;

select is((select is_active from public.cleaning_schedules where id = 'a2000000-0000-4000-8000-000000000001'), true,
  'the staff attempt changed nothing');

-- ---------- replace_schedule (admin) ----------
select set_config('request.jwt.claims', json_build_object('sub', 'b0000000-0000-4000-8000-0000000000a0', 'role', 'authenticated', 'app_role', 'admin')::text, true);
set local role authenticated;
create temp table replaced on commit drop as
select public.replace_schedule('a2000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-0000000000b2', 'weekly', array[1,3]::smallint[], '10:00', '11:00', true) as new_id;
reset role;

select isnt((select new_id from replaced), null, 'an admin replacement returns the new schedule id');
select is((select is_active from public.cleaning_schedules where id = 'a2000000-0000-4000-8000-000000000001'), false, 'the old schedule is deactivated');
select is((select window_start::text from public.cleaning_schedules where id = (select new_id from replaced)), '10:00:00', 'the new schedule has the new window');
select is((select room_id from public.cleaning_schedules where id = (select new_id from replaced)), 'a1000000-0000-4000-8000-000000000001'::uuid, 'the new schedule keeps the room');
select is((select count(*)::int from public.audit_log where action = 'schedule_created' and payload ->> 'schedule_id' = (select new_id::text from replaced)), 1,
  'the new schedule is audited');
select is((select count(*)::int from public.audit_log where action = 'schedule_updated' and payload ->> 'schedule_id' = 'a2000000-0000-4000-8000-000000000001'), 1,
  'the deactivation is audited');
select is((public.get_scan('a3000000-0000-4000-8000-000000000001') ->> 'withinWindow')::boolean, true,
  'a past scan stays inside its window after the schedule was replaced');

-- ---------- get_scans and get_checklist_template ----------
select set_config('request.jwt.claims', json_build_object('sub', 'b0000000-0000-4000-8000-0000000000b1', 'role', 'authenticated', 'app_role', 'staff')::text, true);
set local role authenticated;
select is(jsonb_array_length(public.get_scans(array['a3000000-0000-4000-8000-000000000001', 'a3000000-0000-4000-8000-000000000003']::uuid[])), 1,
  'get_scans returns only the caller''s own scans');
select is(jsonb_array_length(public.get_checklist_template()), 4, 'staff can read the checklist template');
select throws_ok($$select public.get_scans((select array_agg(gen_random_uuid()) from generate_series(1, 101)))$$, 'P0001', 'VALIDATION_FAILED',
  'get_scans refuses more than 100 ids');
reset role;
select set_config('request.jwt.claims', '{}', true);
set local role authenticated;
select throws_ok($$select public.get_checklist_template()$$, 'P0001', 'FORBIDDEN', 'no caller, no template');
reset role;

-- ---------- Storage delete policy exists and is narrow ----------
select ok(exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects'
                  and policyname = 'photos_delete_unattached_own' and cmd = 'DELETE'),
  'the unattached-delete policy exists');

select * from finish();
rollback;
