-- Security baseline: RLS on every table, deny-by-default grants, append-only audit, no anon access.
begin;
create extension if not exists pgtap with schema extensions;
select plan(15);

select ok(
  (select bool_and(c.relrowsecurity) from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r'),
  'RLS is enabled on every public table');

select is(
  (select count(*)::int from information_schema.role_table_grants
    where table_schema = 'public' and grantee = 'anon'),
  0, 'anon has no table grants in public');

select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'EXECUTE')),
  0, 'anon cannot execute any public function');

select ok(not has_table_privilege('authenticated', 'public.audit_log', 'INSERT'), 'authenticated cannot insert into audit_log');
select ok(not has_table_privilege('authenticated', 'public.audit_log', 'UPDATE'), 'authenticated cannot update audit_log');
select ok(not has_table_privilege('authenticated', 'public.audit_log', 'DELETE'), 'authenticated cannot delete from audit_log');
select ok(not has_table_privilege('authenticated', 'public.audit_log', 'TRUNCATE'), 'authenticated cannot truncate audit_log');

select ok(has_function_privilege('authenticated', 'public.record_scan(uuid,text,timestamptz,jsonb,integer,integer)', 'EXECUTE'),
  'authenticated can call record_scan');
select ok(not has_function_privilege('anon', 'public.record_scan(uuid,text,timestamptz,jsonb,integer,integer)', 'EXECUTE'),
  'anon cannot call record_scan');
select ok(not has_function_privilege('authenticated', 'public.custom_access_token_hook(jsonb)', 'EXECUTE'),
  'clients cannot call the auth hook directly');
select ok(has_function_privilege('supabase_auth_admin', 'public.custom_access_token_hook(jsonb)', 'EXECUTE'),
  'the auth admin role can call the hook');

select ok(not has_column_privilege('authenticated', 'public.rooms', 'qr_token', 'UPDATE'), 'clients cannot update rooms.qr_token');
select ok(not has_column_privilege('authenticated', 'public.profiles', 'role', 'UPDATE'), 'clients cannot update profiles.role');
select ok(not has_column_privilege('authenticated', 'public.scans', 'photo_url', 'UPDATE'), 'clients cannot update scans.photo_url');
select ok(not has_table_privilege('authenticated', 'public.scans', 'INSERT'), 'clients cannot insert scans directly');

select * from finish();
rollback;
