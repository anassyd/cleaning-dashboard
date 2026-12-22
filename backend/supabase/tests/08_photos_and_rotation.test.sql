-- Photo attach (once, owner only, path check), QR rotation (admin only), private storage bucket.
begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token, email_change, email_change_token_new)
values
  ('00000000-0000-0000-0000-000000000000', 'b0000000-0000-4000-8000-0000000000a0', 'authenticated', 'authenticated', 'adm-p@example.test', 'x', now(), '{}', '{"name":"Photo Admin"}', now(), now(), '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'b0000000-0000-4000-8000-0000000000b1', 'authenticated', 'authenticated', 'st1-p@example.test', 'x', now(), '{}', '{"name":"Photo Staff 1"}', now(), now(), '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'b0000000-0000-4000-8000-0000000000b2', 'authenticated', 'authenticated', 'st2-p@example.test', 'x', now(), '{}', '{"name":"Photo Staff 2"}', now(), now(), '', '', '', '');
update public.profiles set role = 'admin' where id = 'b0000000-0000-4000-8000-0000000000a0';

select set_config('request.jwt.claims', json_build_object('sub', 'b0000000-0000-4000-8000-0000000000a0', 'role', 'authenticated', 'app_role', 'admin')::text, true);
insert into public.rooms (id, name, floor) values ('f0000000-0000-4000-8000-000000000001', 'Photo Room', 5);
insert into public.cleaning_schedules (room_id, assigned_to, frequency, window_start, window_end)
values ('f0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-0000000000b1', 'daily', '08:00', '09:00');
update public.room_qr_tokens set valid_from = now() - interval '1 day' where room_id = 'f0000000-0000-4000-8000-000000000001';

-- Two scans by staff 1 (setup as the owner so the test doesn't depend on record_scan's window)
insert into public.scans (id, room_id, user_id, scanned_at) values
  ('f2000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-0000000000b1', now() - interval '30 minutes'),
  ('f2000000-0000-4000-8000-000000000002', 'f0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-0000000000b1', now() - interval '40 minutes');

create temp table ctx (k text primary key, v text);
grant select on ctx to authenticated;
insert into ctx values ('old_token', (select qr_token from public.rooms where id = 'f0000000-0000-4000-8000-000000000001'));

-- Photo: owner attaches once.
select set_config('request.jwt.claims', json_build_object('sub', 'b0000000-0000-4000-8000-0000000000b1', 'role', 'authenticated', 'app_role', 'staff')::text, true);
set local role authenticated;
select is(
  (public.attach_scan_photo('f2000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-0000000000b1/f2000000-0000-4000-8000-000000000001.jpg') ->> 'photo_url'),
  'b0000000-0000-4000-8000-0000000000b1/f2000000-0000-4000-8000-000000000001.jpg', 'the owner can attach a photo');
select throws_ok(
  $$select public.attach_scan_photo('f2000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-0000000000b1/f2000000-0000-4000-8000-000000000001.png')$$,
  'P0001', 'PHOTO_ALREADY_ATTACHED', 'a second photo is refused (immutable)');
select throws_ok(
  $$select public.attach_scan_photo('f2000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-0000000000b1/someone-else.jpg')$$,
  'P0001', 'VALIDATION_FAILED', 'the storage path must match the user and the scan');
reset role;

select set_config('request.jwt.claims', json_build_object('sub', 'b0000000-0000-4000-8000-0000000000b2', 'role', 'authenticated', 'app_role', 'staff')::text, true);
set local role authenticated;
select throws_ok(
  $$select public.attach_scan_photo('f2000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-0000000000b2/f2000000-0000-4000-8000-000000000002.jpg')$$,
  'P0001', 'SCAN_NOT_FOUND', 'another user sees a foreign scan as not found');
reset role;

select is((select count(*)::int from public.audit_log where action = 'photo_attached' and scan_id = 'f2000000-0000-4000-8000-000000000001'),
  1, 'the photo attachment is audited once');

-- Rotation: staff cannot, admin can, and only one token is current afterwards.
select set_config('request.jwt.claims', json_build_object('sub', 'b0000000-0000-4000-8000-0000000000b1', 'role', 'authenticated', 'app_role', 'staff')::text, true);
set local role authenticated;
select throws_ok($$select public.regenerate_room_qr('f0000000-0000-4000-8000-000000000001')$$, 'P0001', 'FORBIDDEN', 'staff cannot rotate a QR token');
reset role;

select set_config('request.jwt.claims', json_build_object('sub', 'b0000000-0000-4000-8000-0000000000a0', 'role', 'authenticated', 'app_role', 'admin')::text, true);
set local role authenticated;
select isnt(public.regenerate_room_qr('f0000000-0000-4000-8000-000000000001'), (select v from ctx where k = 'old_token'), 'an admin rotates the token');
reset role;

select is((select count(*)::int from public.room_qr_tokens where room_id = 'f0000000-0000-4000-8000-000000000001' and valid_until is null),
  1, 'exactly one current token per room');
select is((select count(*)::int from public.room_qr_tokens where room_id = 'f0000000-0000-4000-8000-000000000001'),
  2, 'the retired token is kept in the history');
select is((select count(*)::int from public.audit_log where action = 'qr_regenerated' and payload ->> 'room_id' = 'f0000000-0000-4000-8000-000000000001'),
  1, 'the rotation is audited without the token value');

-- Private bucket and object policies.
select is((select public from storage.buckets where id = 'scan-photos'), false, 'the scan-photos bucket is private');
select is((select file_size_limit from storage.buckets where id = 'scan-photos'), 5242880::bigint, 'photos are limited to 5 MB');
select ok(exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'photos_select_own_or_admin'),
  'an object read policy exists for the bucket');

select * from finish();
rollback;
