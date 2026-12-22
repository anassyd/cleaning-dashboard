-- The local seed produces a usable demo: users, rooms, schedules, history and a valid audit chain.
-- It counts the seed's own rows (by room name and email), so data added later by other tests
-- (API integration runs) doesn't change the result.
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

select is((select count(*)::int from public.rooms where name ~ '^Room [12]0[1-6]$' and floor in (1, 2)), 12,
  'twelve seeded rooms (floors 1 and 2)');
select is((select array_agg(distinct priority order by priority) from public.rooms where name ~ '^Room [12]0[1-6]$'),
  array['high', 'low', 'medium'], 'seeded rooms have a mix of priorities (D-44)');
select is((select count(*)::int from public.cleaning_schedules s join public.rooms r on r.id = s.room_id where r.name ~ '^Room [12]0[1-6]$'), 17,
  'seventeen seeded schedules (incl. two all-day demo schedules)');
select is((select count(*)::int from public.profiles p join auth.users u on u.id = p.id where p.role = 'admin' and u.email = 'admin@cleaningplan.test'), 1,
  'the seeded admin exists and is admin');
select is((select count(*)::int from public.profiles p join auth.users u on u.id = p.id where p.role = 'staff' and u.email like 'staff%@cleaningplan.test'), 4,
  'four seeded staff');
select ok((select count(*) from public.scans) > 0, 'history exists');
select ok((select count(*) from public.scans where clock_suspicious) > 0, 'some scans have a suspicious device clock');
select ok((select count(*) from public.scans where synced_at - scanned_at > interval '1 hour') > 0, 'some scans were synced hours later (offline)');
select ok((select count(*) from public.scans s where not exists (select 1 from public.audit_log a where a.scan_id = s.id)) = 0,
  'every scan has an audit entry');
select is((select jsonb_array_length(items) from public.checklist_templates where version = 1), 4, 'checklist template version 1 holds the four defaults');
select is((select count(*)::int from public.app_settings where key = 'app_timezone'), 1, 'the facility time zone is seeded');

select is(
  (select count(*)::int from public.room_qr_tokens t join public.rooms r on r.id = t.room_id where r.name = 'Room 105'),
  2, 'the rotated room has two tokens in its history');
select is(
  (select count(*)::int from public.room_qr_tokens t join public.rooms r on r.id = t.room_id where r.name = 'Room 105' and t.valid_until is null),
  1, 'the rotated room has one current token');

select set_config('request.jwt.claims', json_build_object('sub', 'a0000000-0000-4000-8000-000000000001', 'role', 'authenticated', 'app_role', 'admin')::text, true);
set local role authenticated;
select is((public.verify_audit_chain() ->> 'valid')::boolean, true, 'the audit chain verifies');
reset role;

select * from finish();
rollback;
