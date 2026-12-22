-- report_trends: daily done / late / missed counts, period totals, the previous period and today's list.
-- Fixed dates in 2020 (before any seeded schedule), so only this file's schedule counts.
begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token, email_change, email_change_token_new)
values
  ('00000000-0000-0000-0000-000000000000', 'b0000000-0000-4000-8000-0000000013a0', 'authenticated', 'authenticated', 'adm-trends@example.test', 'x', now(), '{}', '{"name":"Trends Admin"}', now(), now(), '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'b0000000-0000-4000-8000-0000000013b1', 'authenticated', 'authenticated', 'st-trends@example.test', 'x', now(), '{}', '{"name":"Trends Staff"}', now(), now(), '', '', '', '');
update public.profiles set role = 'admin' where id = 'b0000000-0000-4000-8000-0000000013a0';

select set_config('request.jwt.claims', json_build_object('sub', 'b0000000-0000-4000-8000-0000000013a0', 'role', 'authenticated', 'app_role', 'admin')::text, true);
insert into public.rooms (id, name, floor) values ('a1000000-0000-4000-8000-000000001301', 'Trends Room', 9);
insert into public.cleaning_schedules (id, room_id, assigned_to, frequency, window_start, window_end, created_at, updated_at)
values ('a2000000-0000-4000-8000-000000001301', 'a1000000-0000-4000-8000-000000001301', 'b0000000-0000-4000-8000-0000000013b1', 'daily', '08:00', '09:00', '2020-01-01 00:00+02', '2020-01-01 00:00+02');
-- 01-01 missed, 01-02 done (in the window), 01-03 late (after the window), 01-04 missed, 01-05 due (window open).
insert into public.scans (id, room_id, user_id, scanned_at, synced_at) values
  ('a3000000-0000-4000-8000-000000001301', 'a1000000-0000-4000-8000-000000001301', 'b0000000-0000-4000-8000-0000000013b1', '2020-01-02 08:30:00+02', '2020-01-02 08:31:00+02'),
  ('a3000000-0000-4000-8000-000000001302', 'a1000000-0000-4000-8000-000000001301', 'b0000000-0000-4000-8000-0000000013b1', '2020-01-03 10:00:00+02', '2020-01-03 10:01:00+02');

create temporary table r as select public.report_trends(7, '2020-01-05 08:30:00+02') as j;

select is((select jsonb_array_length(j -> 'series') from r), 7, 'one point per day of the period');
select is((select j ->> 'from' from r), '2019-12-30', 'the period ends today (facility time zone)');
select is((select j -> 'series' -> 3 ->> 'date' from r), '2020-01-02', 'points are in date order');
select is((select (j -> 'series' -> 3 ->> 'done')::int from r), 1, 'a scan in the window counts as done');
select is((select (j -> 'series' -> 4 ->> 'late')::int from r), 1, 'a scan after the window counts as late');
select is((select (j -> 'series' -> 5 ->> 'missed')::int from r), 1, 'no scan counts as missed');
select is((select j -> 'series' -> 6 ->> 'onTimeRate' from r), null, 'a day with nothing closed has no on-time rate');
select is((select j -> 'totals' from r),
  '{"scheduled":5,"done":1,"late":1,"missed":2,"onTimeRate":0.2500}'::jsonb, 'the period totals');
select is((select (j -> 'previous' ->> 'scheduled')::int from r), 0, 'the previous period had no occurrences');
select is((select j -> 'today' -> 0 ->> 'status' from r), 'due', 'today lists the open window as due');

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', 'b0000000-0000-4000-8000-0000000013b1', 'role', 'authenticated', 'app_role', 'staff')::text, true);
select throws_ok($$select public.report_trends(7)$$, 'P0001', 'FORBIDDEN', 'staff cannot read the trends');
select set_config('request.jwt.claims', json_build_object('sub', 'b0000000-0000-4000-8000-0000000013a0', 'role', 'authenticated', 'app_role', 'admin')::text, true);
select throws_ok($$select public.report_trends(0)$$, 'P0001', 'VALIDATION_FAILED', 'the period must be 1 to 93 days');
reset role;

select ok(not has_function_privilege('anon', 'public.report_trends(integer, timestamptz)', 'execute'), 'anon cannot call report_trends');

select * from finish();
rollback;
