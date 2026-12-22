-- Profiles are created as staff, roles are protected, and the access token hook adds app_role.
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token, email_change, email_change_token_new)
values
  ('00000000-0000-0000-0000-000000000000', 'b0000000-0000-4000-8000-0000000000a0', 'authenticated', 'authenticated', 'adm-t@example.test', 'x', now(), '{}', '{"name":"Test Admin"}', now(), now(), '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'b0000000-0000-4000-8000-0000000000b1', 'authenticated', 'authenticated', 'st1-t@example.test', 'x', now(), '{}', '{"name":"Test Staff"}', now(), now(), '', '', '', '');

select is((select role::text from public.profiles where id = 'b0000000-0000-4000-8000-0000000000b1'), 'staff',
  'a new auth user gets a staff profile');
select is((select name from public.profiles where id = 'b0000000-0000-4000-8000-0000000000b1'), 'Test Staff',
  'the profile name comes from the sign-up metadata');

-- Setup (no JWT, so the role guard is not involved)
update public.profiles set role = 'admin' where id = 'b0000000-0000-4000-8000-0000000000a0';

select is(
  public.custom_access_token_hook(jsonb_build_object('user_id', 'b0000000-0000-4000-8000-0000000000a0',
    'claims', jsonb_build_object('sub', 'b0000000-0000-4000-8000-0000000000a0', 'role', 'authenticated')))->'claims'->>'app_role',
  'admin', 'the hook adds app_role=admin for an admin');
select is(
  public.custom_access_token_hook(jsonb_build_object('user_id', 'b0000000-0000-4000-8000-0000000000b1',
    'claims', jsonb_build_object('sub', 'b0000000-0000-4000-8000-0000000000b1', 'role', 'authenticated')))->'claims'->>'app_role',
  'staff', 'the hook adds app_role=staff for a staff member');
select is(
  public.custom_access_token_hook(jsonb_build_object('user_id', 'b0000000-0000-4000-8000-0000000000b1',
    'claims', jsonb_build_object('role', 'authenticated')))->'claims'->>'role',
  'authenticated', 'the hook never touches the reserved role claim');
select ok(
  not (public.custom_access_token_hook(jsonb_build_object('user_id', gen_random_uuid()::text, 'claims', '{}'::jsonb))->'claims' ? 'app_role'),
  'a user without a profile gets no app_role claim');

-- As staff, through the API role
select set_config('request.jwt.claims', json_build_object('sub', 'b0000000-0000-4000-8000-0000000000b1', 'role', 'authenticated', 'app_role', 'staff')::text, true);
set local role authenticated;
select is(public.is_admin(), false, 'is_admin is false for staff');
select throws_ok(
  $$update public.profiles set role = 'admin' where id = 'b0000000-0000-4000-8000-0000000000b1'$$,
  '42501', null, 'staff cannot change a role (column grant)');
select lives_ok(
  $$update public.profiles set name = 'Test Staff Renamed' where id = 'b0000000-0000-4000-8000-0000000000b1'$$,
  'staff can rename themselves');
reset role;

select * from finish();
rollback;
