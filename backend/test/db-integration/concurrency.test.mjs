// Concurrency and idempotency through the real API path (PostgREST → JWT → RLS → record_scan).
// 20 requests run in parallel on separate connections. This is what a single pgTAP transaction can't show.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { setup, recordScan, rest, rpc, randomUUID } from './helpers.mjs';

let ctx;
before(async () => {
  ctx = await setup();
});

test('20 parallel requests with the same scanId create exactly one scan and one audit entry', async () => {
  const scanId = randomUUID();
  const responses = await Promise.all(
    Array.from({ length: 20 }, () => recordScan(ctx.staff1, ctx.token, scanId)),
  );
  const bodies = await Promise.all(responses.map((r) => r.json()));

  assert.ok(responses.every((r) => r.status === 200), `all calls succeed: ${responses.map((r) => r.status).join(',')}`);
  assert.equal(bodies.filter((b) => b.result === 'created').length, 1, 'exactly one created');
  assert.equal(bodies.filter((b) => b.result === 'duplicate').length, 19, 'nineteen duplicates');
  assert.ok(bodies.every((b) => b.scan.id === scanId), 'every response names the same scan');

  const scans = await (await rest(ctx.admin.token, `scans?id=eq.${scanId}&select=id`)).json();
  assert.equal(scans.length, 1, 'one scan row');
  const audit = await (await rest(ctx.admin.token, `audit_log?scan_id=eq.${scanId}&select=id,action`)).json();
  assert.equal(audit.length, 1, 'one audit entry');
  assert.equal(audit[0].action, 'scan_created');
});

test('20 parallel requests with different scanIds keep the audit chain contiguous and valid', async () => {
  const ids = Array.from({ length: 20 }, () => randomUUID());
  const responses = await Promise.all(ids.map((id) => recordScan(ctx.staff1, ctx.token, id)));
  const bodies = await Promise.all(responses.map((r) => r.json()));
  assert.ok(bodies.every((b) => b.result === 'created'), 'all twenty are created');

  const audit = await (
    await rest(ctx.admin.token, `audit_log?scan_id=in.(${ids.join(',')})&select=id&order=id`)
  ).json();
  assert.equal(audit.length, 20, 'twenty audit entries');
  const auditIds = audit.map((a) => a.id);
  assert.equal(new Set(auditIds).size, 20, 'no id is reused');

  // The chain verifier checks gap-free ids, prev_hash links and every hash.
  const verify = await (await rpc(ctx.admin.token, 'verify_audit_chain')).json();
  assert.equal(verify.valid, true, `chain valid: ${JSON.stringify(verify)}`);
});

test('a retry storm after the scan exists still returns duplicate and writes nothing more', async () => {
  const scanId = randomUUID();
  const first = await (await recordScan(ctx.staff1, ctx.token, scanId)).json();
  assert.equal(first.result, 'created');

  const retries = await Promise.all(Array.from({ length: 10 }, () => recordScan(ctx.staff1, ctx.token, scanId)));
  const bodies = await Promise.all(retries.map((r) => r.json()));
  assert.ok(bodies.every((b) => b.result === 'duplicate'));

  const audit = await (await rest(ctx.admin.token, `audit_log?scan_id=eq.${scanId}&select=id`)).json();
  assert.equal(audit.length, 1, 'still one audit entry');
});

test('another user reusing a scanId concurrently never overwrites the owner', async () => {
  const scanId = randomUUID();
  const [a, b] = await Promise.all([
    recordScan(ctx.staff1, ctx.token, scanId),
    recordScan(ctx.staff2, ctx.token, scanId), // staff 2 may not be assigned to this room
  ]);
  const scans = await (await rest(ctx.admin.token, `scans?id=eq.${scanId}&select=user_id`)).json();
  assert.ok(scans.length <= 1, 'never more than one row');
  if (scans.length === 1) {
    assert.ok([ctx.staff1.id, ctx.staff2.id].includes(scans[0].user_id));
  }
  // At least one of the two must have been refused or a duplicate, never two creations.
  const results = [await a.json(), await b.json()];
  assert.ok(results.filter((r) => r.result === 'created').length <= 1);
});
