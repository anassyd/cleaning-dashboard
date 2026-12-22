import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClientFactory, type ClientFactory, type Db } from '../../src/lib/supabase.js';
import { bearer, dbAs, integrationApp, stack, unique } from '../helpers/app.js';
import { JPEG, multipart } from '../helpers/multipart.js';

let app: FastifyInstance;
let admin: { authorization: string };
let staff1: { authorization: string };
let roomToken: string;

async function newScan(): Promise<string> {
  const scanId = randomUUID();
  const response = await app.inject({
    method: 'POST',
    url: '/scans',
    headers: staff1,
    // After the room's creation (D-15), with a margin for clock drift.
    payload: { scanId, qrToken: roomToken, scannedAt: new Date(Date.now() + 30_000).toISOString() },
  });
  expect(response.statusCode).toBe(201);
  return scanId;
}

function upload(target: FastifyInstance, scanId: string, content = JPEG, headers = staff1, field = 'photo') {
  const form = multipart(field, 'photo.jpg', 'image/jpeg', content);
  return target.inject({ method: 'POST', url: `/scans/${scanId}/photo`, headers: { ...headers, ...form.headers }, payload: form.payload });
}

beforeAll(async () => {
  app = await integrationApp();
  admin = bearer(stack().admin.token);
  staff1 = bearer(stack().staff1.token);
  const room = (await app.inject({ method: 'POST', url: '/rooms', headers: admin, payload: { name: `Photo ${unique()}`, floor: 6 } })).json<{ id: string; qrToken: string }>();
  await app.inject({
    method: 'POST',
    url: `/rooms/${room.id}/schedules`,
    headers: admin,
    payload: { assignedTo: stack().staff1.id, frequency: 'daily', windowStart: '00:00', windowEnd: '23:59' },
  });
  roomToken = room.qrToken;
});
afterAll(async () => {
  await app.close();
});

describe('POST /scans/:id/photo', () => {
  it('stores the photo privately, links it, and returns a working signed URL', async () => {
    const scanId = await newScan();
    const response = await upload(app, scanId);
    expect(response.statusCode).toBe(200);
    const body = response.json<{ id: string; photoUrl: string | null }>();
    expect(body.id).toBe(scanId);
    expect(body.photoUrl).toMatch(/\/storage\/v1\/object\/sign\/scan-photos\//);
    expect(body.photoUrl).not.toContain(`${stack().staff1.id}/${scanId}.jpg"`);

    const fetched = await fetch(body.photoUrl ?? '');
    expect(fetched.status).toBe(200);
    expect(Buffer.from(await fetched.arrayBuffer())).toEqual(JPEG);

    const audit = await dbAs(stack().admin.token).from('audit_log').select('action').eq('scan_id', scanId).eq('action', 'photo_attached');
    expect(audit.data).toHaveLength(1);
  });

  it('refuses a second photo (immutable)', async () => {
    const scanId = await newScan();
    expect((await upload(app, scanId)).statusCode).toBe(200);
    const again = await upload(app, scanId);
    expect(again.statusCode).toBe(409);
    expect(again.json<{ code: string }>().code).toBe('PHOTO_ALREADY_ATTACHED');
  });

  it('checks the real type from the bytes (415), the size (413) and the field name (400)', async () => {
    const scanId = await newScan();
    const fake = await upload(app, scanId, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'));
    expect(fake.statusCode).toBe(415);
    expect(fake.json<{ code: string }>().code).toBe('UNSUPPORTED_MEDIA_TYPE');

    const big = Buffer.concat([JPEG.subarray(0, 3), Buffer.alloc(5 * 1024 * 1024 + 10, 1)]);
    const tooBig = await upload(app, scanId, big);
    expect(tooBig.statusCode).toBe(413);
    expect(tooBig.json<{ code: string }>().code).toBe('PAYLOAD_TOO_LARGE');

    expect((await upload(app, scanId, JPEG, staff1, 'picture')).statusCode).toBe(400);
  });

  it('refuses a body that is not multipart', async () => {
    const scanId = await newScan();
    const response = await app.inject({ method: 'POST', url: `/scans/${scanId}/photo`, headers: staff1, payload: { photo: 'base64...' } });
    expect(response.statusCode).toBe(415);
  });

  it('hides other people\'s scans (404) and is staff-only', async () => {
    const scanId = await newScan();
    expect((await upload(app, scanId, JPEG, bearer(stack().staff2.token))).statusCode).toBe(404);
    expect((await upload(app, randomUUID())).statusCode).toBe(404);
    expect((await upload(app, scanId, JPEG, admin)).statusCode).toBe(403);
    expect((await upload(app, scanId, JPEG, {} as { authorization: string })).statusCode).toBe(401);
  });

  it('compensates: if linking fails after the upload, the uploaded object is removed', async () => {
    const real = createClientFactory({ SUPABASE_URL: stack().url, SUPABASE_ANON_KEY: stack().anonKey, DB_TIMEOUT_MS: 5000 });
    // Same clients, except attach_scan_photo fails as if the scan had disappeared in between.
    const failing: ClientFactory = {
      anon: () => real.anon(),
      user: (token) => {
        const client = real.user(token);
        const original = client.rpc.bind(client);
        const rpc = ((fn: string, args?: unknown) =>
          fn === 'attach_scan_photo'
            ? Promise.resolve({ data: null, error: { code: 'P0001', message: 'SCAN_NOT_FOUND', details: '', hint: '' }, count: null, status: 400, statusText: 'Bad Request' })
            : original(fn as never, args as never)) as unknown as Db['rpc'];
        return Object.assign(client, { rpc });
      },
    };
    const brokenApp = await integrationApp(failing);
    try {
      const scanId = await newScan();
      const response = await upload(brokenApp, scanId);
      expect(response.statusCode).toBe(404);

      const objectPath = `${stack().staff1.id}/${scanId}.jpg`;
      const stillThere = await dbAs(stack().admin.token).storage.from('scan-photos').download(objectPath);
      expect(stillThere.error).not.toBeNull();
      const listed = await dbAs(stack().staff1.token).storage.from('scan-photos').list(stack().staff1.id, { search: scanId });
      expect(listed.data).toEqual([]);

      // And the scan is still free to receive a photo through the normal path.
      expect((await upload(app, scanId)).statusCode).toBe(200);
    } finally {
      await brokenApp.close();
    }
  });

  it('links an object left behind by an earlier interrupted attempt instead of failing', async () => {
    const scanId = await newScan();
    // Simulate a crash after the upload: the object exists, the scan has no photo yet.
    const leftover = await dbAs(stack().staff1.token)
      .storage.from('scan-photos')
      .upload(`${stack().staff1.id}/${scanId}.jpg`, JPEG, { contentType: 'image/jpeg' });
    expect(leftover.error).toBeNull();

    const response = await upload(app, scanId);
    expect(response.statusCode).toBe(200);
    expect(response.json<{ photoUrl: string | null }>().photoUrl).not.toBeNull();
  });
});
