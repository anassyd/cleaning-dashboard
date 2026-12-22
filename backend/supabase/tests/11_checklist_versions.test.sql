-- Q-37 / D-37: versioned checklist templates. A template change while scans are queued offline
-- must not reject those scans: each scan is checked against the version it was made with.
begin;
create extension if not exists pgtap with schema extensions;
select plan(21);

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token, email_change, email_change_token_new)
values
  ('00000000-0000-0000-0000-000000000000', 'b0000000-0000-4000-8000-0000000000a0', 'authenticated', 'authenticated', 'adm-cl@example.test', 'x', now(), '{}', '{"name":"Checklist Admin"}', now(), now(), '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'b0000000-0000-4000-8000-0000000000b1', 'authenticated', 'authenticated', 'st-cl@example.test', 'x', now(), '{}', '{"name":"Checklist Staff"}', now(), now(), '', '', '', '');
update public.profiles set role = 'admin' where id = 'b0000000-0000-4000-8000-0000000000a0';

select set_config('request.jwt.claims', json_build_object('sub', 'b0000000-0000-4000-8000-0000000000a0', 'role', 'authenticated', 'app_role', 'admin')::text, true);
insert into public.rooms (id, name, floor) values ('c1000000-0000-4000-8000-000000000001', 'Checklist Room', 3);
insert into public.cleaning_schedules (room_id, assigned_to, frequency, window_start, window_end)
values ('c1000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-0000000000b1', 'daily', '00:00', '23:59');
update public.room_qr_tokens set valid_from = now() - interval '1 day' where room_id = 'c1000000-0000-4000-8000-000000000001';

create temp table ctx (k text primary key, v text);
grant select on ctx to authenticated;
insert into ctx values ('token', (select qr_token from public.rooms where id = 'c1000000-0000-4000-8000-000000000001'));
insert into ctx values ('v_before', (select max(version)::text from public.checklist_templates));

-- ---------- Setup facts ----------
select ok((select count(*) from public.checklist_templates) >= 1, 'at least one template version exists');
select ok(not has_function_privilege('authenticated', 'public.checklist_is_valid(jsonb,integer,uuid)', 'EXECUTE'), 'the validator is internal');
select ok(not has_function_privilege('anon', 'public.publish_checklist_template(jsonb)', 'EXECUTE'), 'anon cannot publish templates');

-- ---------- Publishing (admin only, validated, immutable) ----------
select set_config('request.jwt.claims', json_build_object('sub', 'b0000000-0000-4000-8000-0000000000b1', 'role', 'authenticated', 'app_role', 'staff')::text, true);
set local role authenticated;
select throws_ok($$select public.publish_checklist_template('[{"key":"x","label":"X"}]')$$, 'P0001', 'FORBIDDEN', 'staff cannot publish a template');
reset role;

select set_config('request.jwt.claims', json_build_object('sub', 'b0000000-0000-4000-8000-0000000000a0', 'role', 'authenticated', 'app_role', 'admin')::text, true);
set local role authenticated;
select throws_ok($$select public.publish_checklist_template('[]')$$, 'P0001', 'VALIDATION_FAILED', 'an empty template is refused');
select throws_ok($$select public.publish_checklist_template('[{"key":"a","label":"A"},{"key":"a","label":"B"}]')$$, 'P0001', 'VALIDATION_FAILED', 'repeated keys are refused');
select throws_ok($$select public.publish_checklist_template('[{"key":"Bad Key","label":"A"}]')$$, 'P0001', 'VALIDATION_FAILED', 'keys must be lowercase identifiers');
-- New version without "supplies_restocked", plus a new item.
create temp table published on commit drop as
select public.publish_checklist_template('[{"key":"floor_mopped","label":"Floor mopped"},{"key":"bins_emptied","label":"Bins emptied"},{"key":"windows_cleaned","label":"Windows cleaned"}]') as v;
reset role;

select is((select v from published), (select v::int + 1 from ctx where k = 'v_before'), 'publishing adds the next version');
select throws_ok($$update public.checklist_templates set items = '[]' where version = 1$$, 'P0001', 'checklist templates are immutable; publish a new version',
  'a published version can never change');

-- ---------- Staff see the current version ----------
select set_config('request.jwt.claims', json_build_object('sub', 'b0000000-0000-4000-8000-0000000000b1', 'role', 'authenticated', 'app_role', 'staff')::text, true);
set local role authenticated;
select is((public.get_my_rooms() ->> 'checklistVersion')::int, (select v from published), 'get_my_rooms returns the current version');
select is(jsonb_array_length(public.get_my_rooms() -> 'checklistTemplate'), 3, 'and its items');

-- ---------- The offline scenario: scans made with the OLD version sync after the change ----------
select is(
  public.record_scan('c2000000-0000-4000-8000-000000000001', (select v from ctx where k = 'token'), now() - interval '2 hours',
    '[{"key":"supplies_restocked","label":"Supplies restocked","checked":true}]', null, 1) ->> 'result',
  'created', 'a scan made with version 1 (an item removed since) is accepted');
select is(
  public.record_scan('c2000000-0000-4000-8000-000000000002', (select v from ctx where k = 'token'), now() - interval '1 minute',
    '[{"key":"windows_cleaned","label":"Windows cleaned","checked":true}]', null, (select v from published)) ->> 'result',
  'created', 'a scan made with the new version is accepted');
select throws_ok(
  $$select public.record_scan('c2000000-0000-4000-8000-000000000003', (select v from ctx where k = 'token'), now() - interval '1 minute',
    '[{"key":"supplies_restocked","label":"Supplies restocked","checked":true}]', null, (select v from published))$$,
  'P0001', 'VALIDATION_FAILED', 'an item that is not in the declared version is refused');
select throws_ok(
  $$select public.record_scan('c2000000-0000-4000-8000-000000000004', (select v from ctx where k = 'token'), now() - interval '1 minute',
    '[{"key":"floor_mopped","label":"Floor mopped","checked":true}]', null, 999999)$$,
  'P0001', 'VALIDATION_FAILED', 'an unknown version is refused');
select is(
  public.record_scan('c2000000-0000-4000-8000-000000000005', (select v from ctx where k = 'token'), now() - interval '1 minute',
    '[{"key":"supplies_restocked","label":"Supplies restocked","checked":false}]', null, null) ->> 'result',
  'created', 'without a declared version, a key from any published version is accepted (older clients)');
select throws_ok(
  $$select public.record_scan('c2000000-0000-4000-8000-000000000006', (select v from ctx where k = 'token'), now() - interval '1 minute',
    '[{"key":"never_existed","label":"X","checked":true}]', null, null)$$,
  'P0001', 'VALIDATION_FAILED', 'a key from no version at all is refused');
reset role;

-- ---------- What is stored and attested ----------
select is((select checklist_version from public.scans where id = 'c2000000-0000-4000-8000-000000000001'), 1, 'the scan stores the version it used');
select is((select checklist -> 0 ->> 'key' from public.scans where id = 'c2000000-0000-4000-8000-000000000001'), 'supplies_restocked',
  'and its snapshot is kept as sent, not rewritten to the current template');
select is((select (payload ->> 'checklist_version')::int from public.audit_log where scan_id = 'c2000000-0000-4000-8000-000000000001'), 1,
  'the version is part of the audit payload (hashed into the chain)');

select set_config('request.jwt.claims', json_build_object('sub', 'b0000000-0000-4000-8000-0000000000a0', 'role', 'authenticated', 'app_role', 'admin')::text, true);
set local role authenticated;
select is((public.verify_audit_chain() ->> 'valid')::boolean, true, 'the chain stays valid with the new payload field');
reset role;

select * from finish();
rollback;
