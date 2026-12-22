-- Audit chain: append-only for clients, verification, and tamper detection (AUDIT §4–§5, D-18).
-- Tamper tests disable the mutation trigger as the owner, which is the documented limit (AUDIT §7).
-- Each case uses a savepoint, so the seeded chain is restored before the next case.
begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

select ok((select count(*) from public.audit_log) > 0, 'the seeded chain is not empty');
select set_config('request.jwt.claims', json_build_object('sub', 'a0000000-0000-4000-8000-000000000001', 'role', 'authenticated', 'app_role', 'admin')::text, true);
select is((public.verify_audit_chain() ->> 'valid')::boolean, true, 'the seeded chain verifies as an admin');

select set_config('request.jwt.claims', json_build_object('sub', 'a0000000-0000-4000-8000-000000000001', 'role', 'authenticated', 'app_role', 'admin')::text, true);
set local role authenticated;
select throws_ok($$update public.audit_log set payload = '{}' where id = 1$$, '42501', null,
  'an authenticated admin cannot update audit_log');
select throws_ok($$delete from public.audit_log where id = 1$$, '42501', null,
  'an authenticated admin cannot delete from audit_log');
select is((public.verify_audit_chain() ->> 'valid')::boolean, true, 'an admin can verify the chain');
reset role;

-- Even the owner is stopped by the append-only trigger for ordinary statements.
select throws_ok($$update public.audit_log set payload = '{}' where id = 1$$, 'P0001', 'audit_log is append-only',
  'the append-only trigger blocks an UPDATE');

-- Staff cannot verify.
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token, email_change, email_change_token_new)
values ('00000000-0000-0000-0000-000000000000', 'b0000000-0000-4000-8000-0000000000b1', 'authenticated', 'authenticated', 'st-audit@example.test', 'x', now(), '{}', '{"name":"Audit Staff"}', now(), now(), '', '', '', '');
select set_config('request.jwt.claims', json_build_object('sub', 'b0000000-0000-4000-8000-0000000000b1', 'role', 'authenticated', 'app_role', 'staff')::text, true);
set local role authenticated;
select throws_ok($$select public.verify_audit_chain()$$, 'P0001', 'FORBIDDEN', 'staff cannot verify the chain');
reset role;

-- Tamper 1: an edited entry is a HASH_MISMATCH at that id.
select set_config('request.jwt.claims', json_build_object('sub', 'a0000000-0000-4000-8000-000000000001', 'role', 'authenticated', 'app_role', 'admin')::text, true);
savepoint tamper_edit;
alter table public.audit_log disable trigger audit_log_block_update_delete;
update public.audit_log set payload = payload || '{"tampered": true}'::jsonb
 where id = (select min(id) + 3 from public.audit_log);
select is(public.verify_audit_chain() ->> 'reason', 'HASH_MISMATCH', 'an edited audit entry is a HASH_MISMATCH');
select is((public.verify_audit_chain() ->> 'firstInvalidId')::bigint, (select min(id) + 3 from public.audit_log),
  'the mismatch points at the edited id');
rollback to savepoint tamper_edit;

-- Tamper 2: a deleted entry leaves a gap.
savepoint tamper_delete;
alter table public.audit_log disable trigger audit_log_block_update_delete;
delete from public.audit_log where id = (select min(id) + 1 from public.audit_log);
select is(public.verify_audit_chain() ->> 'reason', 'SEQUENCE_GAP', 'a deleted audit entry is a SEQUENCE_GAP');
rollback to savepoint tamper_delete;

-- Tamper 3: a scan row edited after it was attested is a SCAN_MISMATCH (the audit row is untouched).
savepoint tamper_scan;
update public.scans set scanned_at = scanned_at - interval '1 minute'
 where id = (select a.scan_id from public.audit_log a where a.action = 'scan_created' order by a.id limit 1);
select is(public.verify_audit_chain() ->> 'reason', 'SCAN_MISMATCH', 'an edited scan row is a SCAN_MISMATCH');
rollback to savepoint tamper_scan;

-- Tamper 4: a scan inserted outside the RPC has no audit entry.
savepoint tamper_unaudited;
insert into public.scans (id, room_id, user_id, scanned_at)
select 'd0000000-0000-4000-8000-0000000000f1', r.id, a.actor_id, now() - interval '2 hours'
  from public.audit_log a
  join public.scans s on s.id = a.scan_id
  join public.rooms r on r.id = s.room_id
 where a.action = 'scan_created'
 limit 1;
select is(public.verify_audit_chain() ->> 'reason', 'SCAN_UNAUDITED', 'a scan without an audit entry is SCAN_UNAUDITED');
rollback to savepoint tamper_unaudited;

-- After every rollback the chain is back to valid.
select is((public.verify_audit_chain() ->> 'valid')::boolean, true, 'the chain is valid again after the tamper cases are rolled back');

select * from finish();
rollback;
