// Storage: real uploads to the local private bucket `scan-photos`, and every denial path.
// Objects live at {userId}/{scanId}.<ext>. Owners write and read their own folder, admins read all,
// nobody can overwrite or delete (photos are immutable, D-21).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { setup, recordScan, rpc, storage, randomUUID, API, JPEG } from './helpers.mjs';

const BUCKET = 'scan-photos';
let ctx;
let scanId;
let objectPath;

before(async () => {
  ctx = await setup();
  scanId = randomUUID();
  const created = await (await recordScan(ctx.staff1, ctx.token, scanId)).json();
  assert.equal(created.result, 'created');
  objectPath = `${ctx.staff1.id}/${scanId}.jpg`;
});

/** Storage reports its real status in the body, while the HTTP status is 400. */
async function reason(res) {
  assert.ok(!res.ok, `expected a refusal, got ${res.status}`);
  const body = await res.json();
  return Number(body.statusCode);
}

const upload = (user, path, body = JPEG, type = 'image/jpeg', extra = {}) =>
  storage(user?.token, `object/${BUCKET}/${path}`, {
    method: 'POST',
    headers: { 'content-type': type, ...extra },
    body,
  });

const download = (user, path) => storage(user?.token, `object/authenticated/${BUCKET}/${path}`);

test('the owner uploads a photo, links it to the scan, and reads it through a signed URL', async () => {
  const up = await upload(ctx.staff1, objectPath);
  assert.equal(up.status, 200, `upload: ${up.status} ${await up.clone().text()}`);

  const attached = await rpc(ctx.staff1.token, 'attach_scan_photo', { p_scan_id: scanId, p_path: objectPath });
  assert.equal(attached.status, 200, await attached.clone().text());
  assert.equal((await attached.json()).photo_url, objectPath, 'the scan stores the object path, not a URL');

  const signRes = await storage(ctx.staff1.token, `object/sign/${BUCKET}/${objectPath}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ expiresIn: 60 }),
  });
  assert.equal(signRes.status, 200, await signRes.clone().text());
  const { signedURL } = await signRes.json();
  const signed = await fetch(`${API}/storage/v1${signedURL}`);
  assert.equal(signed.status, 200, 'the signed URL serves the photo');
  assert.deepEqual(Buffer.from(await signed.arrayBuffer()), JPEG, 'the bytes round-trip unchanged');
});

test('a second photo for the same scan is refused', async () => {
  const again = await rpc(ctx.staff1.token, 'attach_scan_photo', { p_scan_id: scanId, p_path: objectPath });
  assert.equal(again.status, 400);
  assert.match(await again.text(), /PHOTO_ALREADY_ATTACHED/);
});

test('an admin can read any staff photo', async () => {
  const res = await download(ctx.admin, objectPath);
  assert.equal(res.status, 200);
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), JPEG);
});

test('anonymous access is denied: upload, download and sign', async () => {
  const anonUp = await upload(null, `${ctx.staff1.id}/${randomUUID()}.jpg`);
  assert.equal(await reason(anonUp), 403, 'anonymous upload is refused by RLS');
  const anonDown = await download(null, objectPath);
  assert.equal(await reason(anonDown), 404, 'anonymous download finds nothing');
  const anonSign = await storage(null, `object/sign/${BUCKET}/${objectPath}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ expiresIn: 60 }),
  });
  assert.ok([403, 404].includes(await reason(anonSign)), 'anonymous signing is refused');
});

test('the bucket is private: the public URL does not serve the object', async () => {
  const res = await fetch(`${API}/storage/v1/object/public/${BUCKET}/${objectPath}`);
  assert.equal(await reason(res), 404, 'the public URL does not serve a private bucket');
});

test('another staff member cannot read, sign or list the photo', async () => {
  const read = await download(ctx.staff2, objectPath);
  assert.equal(await reason(read), 404, 'staff 2 gets not-found, so existence is not leaked');

  const sign = await storage(ctx.staff2.token, `object/sign/${BUCKET}/${objectPath}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ expiresIn: 60 }),
  });
  assert.ok([403, 404].includes(await reason(sign)), 'staff 2 cannot sign');

  const list = await storage(ctx.staff2.token, `object/list/${BUCKET}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ prefix: ctx.staff1.id, limit: 100 }),
  });
  assert.equal(list.status, 200);
  assert.deepEqual(await list.json(), [], 'staff 2 sees nothing in staff 1 folder');
});

test('uploading into another user folder is denied', async () => {
  const res = await upload(ctx.staff2, `${ctx.staff1.id}/${randomUUID()}.jpg`);
  assert.equal(await reason(res), 403, 'a cross-folder upload is refused by RLS');
});

test('the bucket rejects a disallowed type and an oversize file', async () => {
  const wrongType = await upload(ctx.staff1, `${ctx.staff1.id}/${randomUUID()}.txt`, Buffer.from('not an image'), 'text/plain');
  assert.equal(await reason(wrongType), 415, 'text/plain is an unsupported type');

  const tooBig = await upload(ctx.staff1, `${ctx.staff1.id}/${randomUUID()}.jpg`, Buffer.alloc(5 * 1024 * 1024 + 1, 1));
  assert.equal(await reason(tooBig), 413, 'over 5 MB is too large');
});

test('photos are immutable: overwrite, upsert and delete by the owner do not change the object', async () => {
  const other = Buffer.concat([JPEG, Buffer.from([0, 1, 2, 3])]);

  const put = await storage(ctx.staff1.token, `object/${BUCKET}/${objectPath}`, {
    method: 'PUT',
    headers: { 'content-type': 'image/jpeg' },
    body: other,
  });
  assert.equal(await reason(put), 403, 'overwrite is refused (no update policy)');

  const upsert = await upload(ctx.staff1, objectPath, other, 'image/jpeg', { 'x-upsert': 'true' });
  assert.equal(await reason(upsert), 403, 'upsert is refused (no update policy)');

  const del = await storage(ctx.staff1.token, `object/${BUCKET}/${objectPath}`, { method: 'DELETE' });
  assert.equal(await reason(del), 403, 'delete is refused (no delete policy)');

  const after = await download(ctx.admin, objectPath);
  assert.equal(after.status, 200, 'the object is still there');
  assert.deepEqual(Buffer.from(await after.arrayBuffer()), JPEG, 'and unchanged');
});
