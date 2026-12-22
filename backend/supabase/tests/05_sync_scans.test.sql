-- sync_scans: one sub-transaction per item (G5). Mixed batch, per-item codes, size limit.
begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token, email_change, email_change_token_new)
values
  ('00000000-0000-0000-0000-000000000000', 'b0000000-0000-4000-8000-0000000000a0', 'authenticated', 'authenticated', 'adm-y@example.test', 'x', now(), '{}', '{"name":"Sync Admin"}', now(), now(), '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'b0000000-0000-4000-8000-0000000000b1', 'authenticated', 'authenticated', 'st1-y@example.test', 'x', now(), '{}', '{"name":"Sync Staff"}', now(), now(), '', '', '', '');
update public.profiles set role = 'admin' where id = 'b0000000-0000-4000-8000-0000000000a0';

select set_config('request.jwt.claims', json_build_object('sub', 'b0000000-0000-4000-8000-0000000000a0', 'role', 'authenticated', 'app_role', 'admin')::text, true);
insert into public.rooms (id, name, floor) values ('c0000000-0000-4000-8000-0000000000d1', 'Sync Room', 1);
insert into public.rooms (id, name, floor) values ('c0000000-0000-4000-8000-0000000000d2', 'Sync Unassigned', 1);
insert into public.cleaning_schedules (room_id, assigned_to, frequency, window_start, window_end)
values ('c0000000-0000-4000-8000-0000000000d1', 'b0000000-0000-4000-8000-0000000000b1', 'daily', '08:00', '09:00');
update public.room_qr_tokens set valid_from = now() - interval '1 day' where valid_until is null;

create temp table ctx (k text primary key, v text);
grant select on ctx to authenticated;
insert into ctx values ('t1', (select qr_token from public.rooms where id = 'c0000000-0000-4000-8000-0000000000d1'));
insert into ctx values ('t2', (select qr_token from public.rooms where id = 'c0000000-0000-4000-8000-0000000000d2'));

select set_config('request.jwt.claims', json_build_object('sub', 'b0000000-0000-4000-8000-0000000000b1', 'role', 'authenticated', 'app_role', 'staff')::text, true);
set local role authenticated;

-- Items in scannedAt order: a (created), b (duplicate of a), c (bad token), d (not assigned), e (too far in the future).
create temp table batch on commit drop as
select * from (values
  ('d0000000-0000-4000-8000-00000000a001', (select v from ctx where k = 't1'), now() - interval '20 minutes', null::int),
  ('d0000000-0000-4000-8000-00000000a001', (select v from ctx where k = 't1'), now() - interval '19 minutes', null::int),
  ('d0000000-0000-4000-8000-00000000a002', 'bogus-token',                      now() - interval '18 minutes', null::int),
  ('d0000000-0000-4000-8000-00000000a003', (select v from ctx where k = 't2'), now() - interval '17 minutes', null::int),
  ('d0000000-0000-4000-8000-00000000a004', (select v from ctx where k = 't1'), now() + interval '10 minutes', null::int)
) as b(scan_id, token, at, off);

create temp table result_ctx (r jsonb);
insert into result_ctx
select public.sync_scans(jsonb_agg(jsonb_build_object(
  'scanId', scan_id::text, 'qrToken', token, 'scannedAt', to_char(at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  'clientClockOffsetMs', off) order by at))
from batch;

reset role;

select is(jsonb_array_length((select r from result_ctx) -> 'results'), 5, 'one result per item');
select is((select r -> 'results' -> 0 ->> 'result' from result_ctx), 'created', 'a valid item is created');
select is((select r -> 'results' -> 1 ->> 'result' from result_ctx), 'duplicate', 'an item repeated in the batch is a duplicate');
select is((select r -> 'results' -> 2 ->> 'result' from result_ctx), 'rejected', 'a bad token is rejected per item');
select is((select r -> 'results' -> 2 -> 'error' ->> 'code' from result_ctx), 'QR_TOKEN_INVALID', 'the bad token gets its code');
select is((select r -> 'results' -> 3 -> 'error' ->> 'code' from result_ctx), 'ROOM_NOT_ASSIGNED', 'an unassigned room is rejected per item');
select is((select r -> 'results' -> 4 -> 'error' ->> 'code' from result_ctx), 'SCANNED_AT_OUT_OF_RANGE', 'a future item is rejected per item');
select ok((select r ? 'serverTime' from result_ctx), 'the response carries the server time');

select is((select count(*)::int from public.scans where id = 'd0000000-0000-4000-8000-00000000a001'), 1,
  'the valid item persisted even though others failed');

-- Limits: more than 100 items is a validation error for the whole request.
select throws_ok(
  $$select public.sync_scans((select jsonb_agg(jsonb_build_object('scanId', gen_random_uuid()::text)) from generate_series(1, 101)))$$,
  'P0001', 'VALIDATION_FAILED', 'a batch over 100 items is refused');

select * from finish();
rollback;
