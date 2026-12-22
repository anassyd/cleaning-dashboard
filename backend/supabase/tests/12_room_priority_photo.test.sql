-- Room priority and room photo (D-44): check constraint, column grants, set_room_photo,
-- audit entries, the private room-photos bucket and its object policies per role (incl. anon).
begin;
create extension if not exists pgtap with schema extensions;
select plan(25);

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token, email_change, email_change_token_new)
values
  ('00000000-0000-0000-0000-000000000000', 'c0000000-0000-4000-8000-0000000000a0', 'authenticated', 'authenticated', 'adm-rp@example.test', 'x', now(), '{}', '{"name":"RP Admin"}', now(), now(), '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'c0000000-0000-4000-8000-0000000000b1', 'authenticated', 'authenticated', 'st1-rp@example.test', 'x', now(), '{}', '{"name":"RP Staff 1"}', now(), now(), '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'c0000000-0000-4000-8000-0000000000b2', 'authenticated', 'authenticated', 'st2-rp@example.test', 'x', now(), '{}', '{"name":"RP Staff 2"}', now(), now(), '', '', '', '');
update public.profiles set role = 'admin' where id = 'c0000000-0000-4000-8000-0000000000a0';

-- Fixtures as the admin (the room triggers need an actor).
select set_config('request.jwt.claims', json_build_object('sub', 'c0000000-0000-4000-8000-0000000000a0', 'role', 'authenticated', 'app_role', 'admin')::text, true);
insert into public.rooms (id, name, floor) values ('e0000000-0000-4000-8000-000000000001', 'RP Room', 7);
insert into public.cleaning_schedules (room_id, assigned_to, frequency, window_start, window_end)
values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-0000000000b1', 'daily', '08:00', '09:00');

-- An uploaded object (written directly as the owner; the upload itself goes through Storage).
insert into storage.objects (bucket_id, name)
values ('room-photos', 'e0000000-0000-4000-8000-000000000001/11111111-1111-4111-8111-111111111111.jpg');

-- ---------- Column, constraint, grants ----------
select is((select priority from public.rooms where id = 'e0000000-0000-4000-8000-000000000001'), 'medium',
  'priority defaults to medium');
select throws_ok($$update public.rooms set priority = 'urgent' where id = 'e0000000-0000-4000-8000-000000000001'$$,
  '23514', null, 'the check constraint refuses an unknown priority');
select ok(has_column_privilege('authenticated', 'public.rooms', 'priority', 'UPDATE'), 'clients (RLS: admins) may update rooms.priority');
select ok(not has_column_privilege('authenticated', 'public.rooms', 'photo_path', 'UPDATE'), 'clients cannot update rooms.photo_path');
select ok(not has_column_privilege('authenticated', 'public.rooms', 'photo_path', 'INSERT'), 'clients cannot insert rooms.photo_path');
select ok(not has_function_privilege('anon', 'public.set_room_photo(uuid,text)', 'EXECUTE'), 'anon cannot call set_room_photo');

-- ---------- Priority change by the admin (RLS + audit) ----------
set local role authenticated;
update public.rooms set priority = 'high' where id = 'e0000000-0000-4000-8000-000000000001';
reset role;
select is((select payload ->> 'priority' from public.audit_log
            where action = 'room_updated' and payload ->> 'room_id' = 'e0000000-0000-4000-8000-000000000001'
            order by id desc limit 1),
  'high', 'a priority change is audited as room_updated');

-- Staff can't change a room (RLS: no visible row, nothing updated).
select set_config('request.jwt.claims', json_build_object('sub', 'c0000000-0000-4000-8000-0000000000b1', 'role', 'authenticated', 'app_role', 'staff')::text, true);
set local role authenticated;
update public.rooms set priority = 'low' where id = 'e0000000-0000-4000-8000-000000000001';
reset role;
select is((select priority from public.rooms where id = 'e0000000-0000-4000-8000-000000000001'), 'high',
  'staff cannot change the priority');

-- ---------- set_room_photo ----------
set local role authenticated;
select throws_ok(
  $$select public.set_room_photo('e0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000001/11111111-1111-4111-8111-111111111111.jpg')$$,
  'P0001', 'FORBIDDEN', 'staff cannot set a room photo');
reset role;

select set_config('request.jwt.claims', json_build_object('sub', 'c0000000-0000-4000-8000-0000000000a0', 'role', 'authenticated', 'app_role', 'admin')::text, true);
set local role authenticated;
select throws_ok(
  $$select public.set_room_photo('e0000000-0000-4000-8000-000000000001', 'other-room/11111111-1111-4111-8111-111111111111.jpg')$$,
  'P0001', 'VALIDATION_FAILED', 'the path must belong to the room');
select throws_ok(
  $$select public.set_room_photo('e0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000001/22222222-2222-4222-8222-222222222222.png')$$,
  'P0001', 'VALIDATION_FAILED', 'the object must exist in the bucket');
select throws_ok(
  $$select public.set_room_photo('e0000000-0000-4000-8000-0000000000ff', null)$$,
  'P0001', 'ROOM_NOT_FOUND', 'an unknown room is not found');
select is(
  public.set_room_photo('e0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000001/11111111-1111-4111-8111-111111111111.jpg'),
  null, 'an admin links a photo (no previous photo)');
reset role;

select is((select photo_path from public.rooms where id = 'e0000000-0000-4000-8000-000000000001'),
  'e0000000-0000-4000-8000-000000000001/11111111-1111-4111-8111-111111111111.jpg', 'the path is stored');
select is((select payload ->> 'photo_change' from public.audit_log
            where action = 'room_updated' and payload ->> 'room_id' = 'e0000000-0000-4000-8000-000000000001'
            order by id desc limit 1),
  'set', 'setting the photo is audited');

-- ---------- Object policies ----------
select set_config('request.jwt.claims', json_build_object('sub', 'c0000000-0000-4000-8000-0000000000b1', 'role', 'authenticated', 'app_role', 'staff')::text, true);
set local role authenticated;
select is((select count(*)::int from storage.objects where bucket_id = 'room-photos'
            and name like 'e0000000-0000-4000-8000-000000000001/%'), 1, 'assigned staff can read the room photo object');
select is((select r -> 'room' ->> 'priority' from jsonb_array_elements(public.get_my_rooms() -> 'items') r
            where r -> 'room' ->> 'id' = 'e0000000-0000-4000-8000-000000000001' limit 1),
  'high', 'get_my_rooms returns the room priority');
select is((select r -> 'room' ->> 'photoPath' from jsonb_array_elements(public.get_my_rooms() -> 'items') r
            where r -> 'room' ->> 'id' = 'e0000000-0000-4000-8000-000000000001' limit 1),
  'e0000000-0000-4000-8000-000000000001/11111111-1111-4111-8111-111111111111.jpg', 'get_my_rooms returns the photo path for the API to sign');
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('room-photos', 'e0000000-0000-4000-8000-000000000001/33333333-3333-4333-8333-333333333333.jpg')$$,
  '42501', null, 'staff cannot upload a room photo');
reset role;

select set_config('request.jwt.claims', json_build_object('sub', 'c0000000-0000-4000-8000-0000000000b2', 'role', 'authenticated', 'app_role', 'staff')::text, true);
set local role authenticated;
select is((select count(*)::int from storage.objects where bucket_id = 'room-photos'
            and name like 'e0000000-0000-4000-8000-000000000001/%'), 0, 'unassigned staff cannot read the room photo object');
reset role;

set local role anon;
select is((select count(*)::int from storage.objects where bucket_id = 'room-photos'), 0, 'anon cannot read room photo objects');
reset role;

select set_config('request.jwt.claims', json_build_object('sub', 'c0000000-0000-4000-8000-0000000000a0', 'role', 'authenticated', 'app_role', 'admin')::text, true);
set local role authenticated;
select lives_ok(
  $$insert into storage.objects (bucket_id, name) values ('room-photos', 'e0000000-0000-4000-8000-000000000001/44444444-4444-4444-8444-444444444444.webp')$$,
  'an admin can upload a room photo');
select is(
  public.set_room_photo('e0000000-0000-4000-8000-000000000001', null),
  'e0000000-0000-4000-8000-000000000001/11111111-1111-4111-8111-111111111111.jpg', 'removing returns the previous path');
reset role;

select is((select payload ->> 'photo_change' from public.audit_log
            where action = 'room_updated' and payload ->> 'room_id' = 'e0000000-0000-4000-8000-000000000001'
            order by id desc limit 1),
  'removed', 'removing the photo is audited');
select is((select public from storage.buckets where id = 'room-photos'), false, 'the room-photos bucket is private');

select * from finish();
rollback;
