-- record_scan: atomic, idempotent, domain errors, token history (D-15), clock flag (D-17).
begin;
create extension if not exists pgtap with schema extensions;
select plan(20);

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token, email_change, email_change_token_new)
values
  ('00000000-0000-0000-0000-000000000000', 'b0000000-0000-4000-8000-0000000000a0', 'authenticated', 'authenticated', 'adm-s@example.test', 'x', now(), '{}', '{"name":"Scan Admin"}', now(), now(), '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'b0000000-0000-4000-8000-0000000000b1', 'authenticated', 'authenticated', 'st1-s@example.test', 'x', now(), '{}', '{"name":"Scan Staff 1"}', now(), now(), '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'b0000000-0000-4000-8000-0000000000b2', 'authenticated', 'authenticated', 'st2-s@example.test', 'x', now(), '{}', '{"name":"Scan Staff 2"}', now(), now(), '', '', '', '');
update public.profiles set role = 'admin' where id = 'b0000000-0000-4000-8000-0000000000a0';

-- Setup as admin (triggers need a caller): room R, assigned to staff 1. Staff 2 is not assigned.
select set_config('request.jwt.claims', json_build_object('sub', 'b0000000-0000-4000-8000-0000000000a0', 'role', 'authenticated', 'app_role', 'admin')::text, true);
insert into public.rooms (id, name, floor) values ('c0000000-0000-4000-8000-0000000000c1', 'Scan Room', 3);
insert into public.rooms (id, name, floor) values ('c0000000-0000-4000-8000-0000000000c2', 'Unassigned Room', 3);
insert into public.cleaning_schedules (room_id, assigned_to, frequency, window_start, window_end)
values ('c0000000-0000-4000-8000-0000000000c1', 'b0000000-0000-4000-8000-0000000000b1', 'daily', '08:00', '09:00');

-- The first token was current from before the test; back-date it so scans from earlier are valid.
update public.room_qr_tokens set valid_from = now() - interval '10 days' where room_id = 'c0000000-0000-4000-8000-0000000000c1';
update public.room_qr_tokens set valid_from = now() - interval '10 days' where room_id = 'c0000000-0000-4000-8000-0000000000c2';

create temp table ctx (k text primary key, v text);
grant select on ctx to authenticated;
insert into ctx values ('token_c1_old', (select qr_token from public.rooms where id = 'c0000000-0000-4000-8000-0000000000c1'));
insert into ctx values ('token_c2', (select qr_token from public.rooms where id = 'c0000000-0000-4000-8000-0000000000c2'));

-- Staff 1 (assigned)
select set_config('request.jwt.claims', json_build_object('sub', 'b0000000-0000-4000-8000-0000000000b1', 'role', 'authenticated', 'app_role', 'staff')::text, true);
set local role authenticated;

select is(
  public.record_scan('d0000000-0000-4000-8000-000000000001', (select v from ctx where k = 'token_c1_old'), now() - interval '10 minutes', null, 1500) ->> 'result',
  'created', 'a valid scan is created');
select is(
  public.record_scan('d0000000-0000-4000-8000-000000000001', (select v from ctx where k = 'token_c1_old'), now() - interval '10 minutes', null, 1500) ->> 'result',
  'duplicate', 'the same scan_id again returns duplicate');
select throws_ok(
  $$select public.record_scan('d0000000-0000-4000-8000-000000000002', 'not-a-real-token', now() - interval '5 minutes', null, null)$$,
  'P0001', 'QR_TOKEN_INVALID', 'an unknown token is rejected');
select throws_ok(
  $$select public.record_scan('d0000000-0000-4000-8000-000000000003', (select v from ctx where k = 'token_c1_old'), now() + interval '10 minutes', null, null)$$,
  'P0001', 'SCANNED_AT_OUT_OF_RANGE', 'a scan more than 5 minutes in the future is rejected');
select throws_ok(
  $$select public.record_scan('d0000000-0000-4000-8000-000000000004', (select v from ctx where k = 'token_c1_old'), now() - interval '8 days', null, null)$$,
  'P0001', 'SCANNED_AT_OUT_OF_RANGE', 'a scan older than 7 days is rejected');
select is(
  public.record_scan('d0000000-0000-4000-8000-000000000005', (select v from ctx where k = 'token_c1_old'), now() - interval '5 minutes', null, 180000) ->> 'result',
  'created', 'a scan with a 3-minute clock offset is accepted');
reset role;

select is((select clock_suspicious from public.scans where id = 'd0000000-0000-4000-8000-000000000005'), true,
  'a 3-minute clock offset sets clock_suspicious');
select is((select clock_suspicious from public.scans where id = 'd0000000-0000-4000-8000-000000000001'), false,
  'a 1.5-second offset is not suspicious');

-- Staff 2 (not assigned to Room C1)
select set_config('request.jwt.claims', json_build_object('sub', 'b0000000-0000-4000-8000-0000000000b2', 'role', 'authenticated', 'app_role', 'staff')::text, true);
set local role authenticated;
select throws_ok(
  $$select public.record_scan('d0000000-0000-4000-8000-000000000006', (select v from ctx where k = 'token_c1_old'), now() - interval '5 minutes', null, null)$$,
  'P0001', 'ROOM_NOT_ASSIGNED', 'a staff member not assigned to the room is refused');
select throws_ok(
  $$select public.record_scan('d0000000-0000-4000-8000-000000000001', (select v from ctx where k = 'token_c1_old'), now() - interval '10 minutes', null, null)$$,
  'P0001', 'SCAN_ID_CONFLICT', 'another user reusing a scan_id gets a conflict, not the other scan');
reset role;

-- Admin cannot scan (Q-26)
select set_config('request.jwt.claims', json_build_object('sub', 'b0000000-0000-4000-8000-0000000000a0', 'role', 'authenticated', 'app_role', 'admin')::text, true);
set local role authenticated;
select throws_ok(
  $$select public.record_scan('d0000000-0000-4000-8000-000000000007', (select v from ctx where k = 'token_c1_old'), now() - interval '5 minutes', null, null)$$,
  'P0001', 'FORBIDDEN', 'an admin cannot create scans');
reset role;

-- No caller
select set_config('request.jwt.claims', '{}', true);
set local role authenticated;
select throws_ok(
  $$select public.record_scan('d0000000-0000-4000-8000-000000000008', (select v from ctx where k = 'token_c1_old'), now() - interval '5 minutes', null, null)$$,
  'P0001', 'AUTH_REQUIRED', 'no caller means AUTH_REQUIRED');
reset role;

-- Token rotation (D-15). The old token stays valid for scans made while it was current.
select set_config('request.jwt.claims', json_build_object('sub', 'b0000000-0000-4000-8000-0000000000a0', 'role', 'authenticated', 'app_role', 'admin')::text, true);
set local role authenticated;
select isnt(public.regenerate_room_qr('c0000000-0000-4000-8000-0000000000c1'), null, 'admin can rotate the QR token');
reset role;
insert into ctx values ('token_c1_new', (select qr_token from public.rooms where id = 'c0000000-0000-4000-8000-0000000000c1'));

select set_config('request.jwt.claims', json_build_object('sub', 'b0000000-0000-4000-8000-0000000000b1', 'role', 'authenticated', 'app_role', 'staff')::text, true);
set local role authenticated;
select is(
  public.record_scan('d0000000-0000-4000-8000-000000000010', (select v from ctx where k = 'token_c1_old'), now() - interval '1 hour', null, null) ->> 'result',
  'created', 'an offline scan made before the rotation is accepted after it');
select throws_ok(
  $$select public.record_scan('d0000000-0000-4000-8000-000000000011', (select v from ctx where k = 'token_c1_old'), clock_timestamp() + interval '1 second', null, null)$$,
  'P0001', 'QR_TOKEN_INVALID', 'the old token is rejected for scans made after the rotation');
select is(
  public.record_scan('d0000000-0000-4000-8000-000000000010', (select v from ctx where k = 'token_c1_old'), now() - interval '1 hour', null, null) ->> 'result',
  'duplicate', 'a retry of a recorded scan is still a duplicate after the rotation');
select is(
  public.record_scan('d0000000-0000-4000-8000-000000000012', (select v from ctx where k = 'token_c1_new'), clock_timestamp() + interval '1 second', null, null) ->> 'result',
  'created', 'the new token scans normally');
reset role;

-- Atomicity: each created scan has exactly one scan_created audit entry, in the same transaction.
select is(
  (select count(*)::int from public.audit_log a where a.scan_id = 'd0000000-0000-4000-8000-000000000001' and a.action = 'scan_created'),
  1, 'a created scan has exactly one audit entry');
select is(
  (select count(*)::int from public.scans where id = 'd0000000-0000-4000-8000-000000000001'),
  1, 'the duplicate call did not insert a second row');
select is(
  (select count(*)::int from public.audit_log a where a.scan_id = 'd0000000-0000-4000-8000-000000000001'),
  1, 'the duplicate call did not write a second audit entry');

select * from finish();
rollback;
