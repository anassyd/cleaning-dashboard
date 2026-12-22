import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClientFactory, type ClientFactory, type Db } from '../../src/lib/supabase.js';
import { bearer, dbAs, integrationApp, stack, unique } from '../helpers/app.js';
import { JPEG, PNG_HEADER, multipart } from '../helpers/multipart.js';

// D-44: room priority (display label) and room photo (private bucket, signed URLs only).

interface RoomBody {
  id: string;
  priority: string;
  photoUrl: string | null;
  qrToken: string;
}

interface MyRoomsBody {
  items: { room: { id: string; priority?: string; photoUrl?: string | null } }[];
}

let app: FastifyInstance;
let admin: { authorization: string };
let staff1: { authorization: string };
let staff2: { authorization: string };

async function createRoom(payload: Record<string, unknown> = {}): Promise<RoomBody> {
  const response = await app.inject({ method: 'POST', url: '/rooms', headers: admin, payload: { name: `RP ${unique()}`, floor: 8, ...payload } });
  expect(response.statusCode).toBe(201);
  return response.json<RoomBody>();
}

/** A room with a whole-day daily schedule for staff 1, so it shows on their rooms list today. */
async function assignedRoom(): Promise<RoomBody> {
  const room = await createRoom();
  const schedule = await app.inject({
    method: 'POST',
    url: `/rooms/${room.id}/schedules`,
    headers: admin,
    payload: { assignedTo: stack().staff1.id, frequency: 'daily', windowStart: '00:00', windowEnd: '23:59' },
  });
  expect(schedule.statusCode).toBe(201);
  return room;
}

function upload(target: FastifyInstance, roomId: string, content = JPEG, headers = admin, field = 'photo') {
  const form = multipart(field, 'room.jpg', 'image/jpeg', content);
  return target.inject({ method: 'POST', url: `/rooms/${roomId}/photo`, headers: { ...headers, ...form.headers }, payload: form.payload });
}

async function storedPath(roomId: string): Promise<string | null> {
  const { data, error } = await dbAs(stack().admin.token).from('rooms').select('photo_path').eq('id', roomId).single();
  expect(error).toBeNull();
  return data?.photo_path ?? null;
}

async function objectsOf(roomId: string): Promise<string[]> {
  const { data, error } = await dbAs(stack().admin.token).storage.from('room-photos').list(roomId);
  expect(error).toBeNull();
  return (data ?? []).map((entry) => entry.name);
}

async function lastRoomAudit(roomId: string): Promise<Record<string, unknown> | undefined> {
  const { data } = await dbAs(stack().admin.token)
    .from('audit_log')
    .select('payload')
    .eq('action', 'room_updated')
    .eq('payload->>room_id', roomId)
    .order('id', { ascending: false })
    .limit(1);
  return data?.[0]?.payload as Record<string, unknown> | undefined;
}

beforeAll(async () => {
  app = await integrationApp();
  admin = bearer(stack().admin.token);
  staff1 = bearer(stack().staff1.token);
  staff2 = bearer(stack().staff2.token);
});
afterAll(async () => {
  await app.close();
});

describe('room priority', () => {
  it('defaults to medium, accepts a priority on create, and starts without a photo', async () => {
    const plain = await createRoom();
    expect(plain.priority).toBe('medium');
    expect(plain.photoUrl).toBeNull();
    const high = await createRoom({ priority: 'high' });
    expect(high.priority).toBe('high');
  });

  it('is changed by PATCH, audited, and shown in the list and the detail', async () => {
    const room = await createRoom();
    const patched = await app.inject({ method: 'PATCH', url: `/rooms/${room.id}`, headers: admin, payload: { priority: 'low' } });
    expect(patched.statusCode).toBe(200);
    expect(patched.json<RoomBody>().priority).toBe('low');
    expect((await lastRoomAudit(room.id))?.priority).toBe('low');

    const detail = await app.inject({ method: 'GET', url: `/rooms/${room.id}`, headers: admin });
    expect(detail.json<RoomBody>().priority).toBe('low');
    const list = await app.inject({ method: 'GET', url: '/rooms?pageSize=100&floor=8', headers: admin });
    const listed = list.json<{ items: RoomBody[] }>().items;
    expect(listed.every((item) => ['high', 'medium', 'low'].includes(item.priority) && 'photoUrl' in item)).toBe(true);
  });

  it('refuses an unknown priority (400) and keeps staff out (403)', async () => {
    const room = await createRoom();
    const bad = await app.inject({ method: 'PATCH', url: `/rooms/${room.id}`, headers: admin, payload: { priority: 'urgent' } });
    expect(bad.statusCode).toBe(400);
    expect(bad.json<{ code: string }>().code).toBe('VALIDATION_FAILED');
    const badCreate = await app.inject({ method: 'POST', url: '/rooms', headers: admin, payload: { name: `RP ${unique()}`, floor: 8, priority: 'HIGH' } });
    expect(badCreate.statusCode).toBe(400);
    expect((await app.inject({ method: 'PATCH', url: `/rooms/${room.id}`, headers: staff1, payload: { priority: 'high' } })).statusCode).toBe(403);
  });

  it('appears on the staff rooms list with a photoUrl key (and never a storage path)', async () => {
    const room = await assignedRoom();
    await app.inject({ method: 'PATCH', url: `/rooms/${room.id}`, headers: admin, payload: { priority: 'high' } });
    const response = await app.inject({ method: 'GET', url: '/rooms/my', headers: staff1 });
    expect(response.statusCode).toBe(200);
    const body = response.json<MyRoomsBody>();
    for (const item of body.items) {
      expect(['high', 'medium', 'low']).toContain(item.room.priority);
      expect(item.room).toHaveProperty('photoUrl');
    }
    const mine = body.items.find((item) => item.room.id === room.id);
    expect(mine?.room.priority).toBe('high');
    expect(mine?.room.photoUrl).toBeNull();
    expect(response.body).not.toMatch(/photoPath|photo_path/);
  });
});

describe('POST /rooms/:id/photo and DELETE /rooms/:id/photo', () => {
  it('stores the photo privately, returns a working signed URL, audits it, and shows it to the assigned staff member', async () => {
    const room = await assignedRoom();
    const response = await upload(app, room.id);
    expect(response.statusCode).toBe(200);
    const body = response.json<RoomBody>();
    expect(body.id).toBe(room.id);
    expect(body.photoUrl).toMatch(/\/storage\/v1\/object\/sign\/room-photos\//);
    expect(response.body).not.toMatch(/photoPath|photo_path/);

    const fetched = await fetch(body.photoUrl ?? '');
    expect(fetched.status).toBe(200);
    expect(Buffer.from(await fetched.arrayBuffer())).toEqual(JPEG);

    const path = await storedPath(room.id);
    expect(path).toMatch(new RegExp(`^${room.id}/[0-9a-f-]{36}\\.jpg$`));
    expect((await lastRoomAudit(room.id))?.photo_change).toBe('set');

    const mine = (await app.inject({ method: 'GET', url: '/rooms/my', headers: staff1 })).json<MyRoomsBody>()
      .items.find((item) => item.room.id === room.id);
    expect(mine?.room.photoUrl).toMatch(/\/storage\/v1\/object\/sign\/room-photos\//);
    expect((await fetch(mine?.room.photoUrl ?? '')).status).toBe(200);
  });

  it('does not let an unassigned staff member sign or read the photo (cross-user)', async () => {
    const room = await assignedRoom();
    expect((await upload(app, room.id)).statusCode).toBe(200);
    const path = await storedPath(room.id);
    expect(path).not.toBeNull();

    const signed = await dbAs(stack().staff2.token).storage.from('room-photos').createSignedUrl(path ?? '', 60);
    expect(signed.data).toBeNull();
    const download = await dbAs(stack().staff2.token).storage.from('room-photos').download(path ?? '');
    expect(download.error).not.toBeNull();

    const theirs = (await app.inject({ method: 'GET', url: '/rooms/my', headers: staff2 })).json<MyRoomsBody>();
    expect(theirs.items.some((item) => item.room.id === room.id)).toBe(false);
  });

  it('replaces a photo and removes the old object', async () => {
    const room = await createRoom();
    expect((await upload(app, room.id)).statusCode).toBe(200);
    const first = await storedPath(room.id);
    const second = await upload(app, room.id, PNG_HEADER);
    expect(second.statusCode).toBe(200);
    const path = await storedPath(room.id);
    expect(path).toMatch(/\.png$/);
    expect(path).not.toBe(first);
    expect(await objectsOf(room.id)).toEqual([path?.split('/')[1]]);
  });

  it('removes the photo (audited), and DELETE is idempotent', async () => {
    const room = await createRoom();
    expect((await upload(app, room.id)).statusCode).toBe(200);

    const removed = await app.inject({ method: 'DELETE', url: `/rooms/${room.id}/photo`, headers: admin });
    expect(removed.statusCode).toBe(200);
    expect(removed.json<RoomBody>().photoUrl).toBeNull();
    expect(await storedPath(room.id)).toBeNull();
    expect(await objectsOf(room.id)).toEqual([]);
    expect((await lastRoomAudit(room.id))?.photo_change).toBe('removed');

    const again = await app.inject({ method: 'DELETE', url: `/rooms/${room.id}/photo`, headers: admin });
    expect(again.statusCode).toBe(200);
    expect(again.json<RoomBody>().photoUrl).toBeNull();
  });

  it('checks the real type from the bytes (415), the size (413) and the field name (400)', async () => {
    const room = await createRoom();
    const fake = await upload(app, room.id, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'));
    expect(fake.statusCode).toBe(415);
    expect(fake.json<{ code: string }>().code).toBe('UNSUPPORTED_MEDIA_TYPE');

    const big = Buffer.concat([JPEG.subarray(0, 3), Buffer.alloc(5 * 1024 * 1024 + 10, 1)]);
    const tooBig = await upload(app, room.id, big);
    expect(tooBig.statusCode).toBe(413);
    expect(tooBig.json<{ code: string }>().code).toBe('PAYLOAD_TOO_LARGE');

    const wrongField = await upload(app, room.id, JPEG, admin, 'picture');
    expect(wrongField.statusCode).toBe(400);
    expect(wrongField.json<{ code: string }>().code).toBe('VALIDATION_FAILED');

    const notMultipart = await app.inject({ method: 'POST', url: `/rooms/${room.id}/photo`, headers: admin, payload: { photo: 'x' } });
    expect(notMultipart.statusCode).toBe(415);

    expect(await objectsOf(room.id)).toEqual([]);
  });

  it('answers 400 for a bad id, 404 for an unknown room, 401 without a token and 403 for staff', async () => {
    const room = await createRoom();
    expect((await upload(app, 'not-a-uuid')).statusCode).toBe(400);
    expect((await app.inject({ method: 'DELETE', url: '/rooms/not-a-uuid/photo', headers: admin })).statusCode).toBe(400);

    const unknown = await upload(app, randomUUID());
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json<{ code: string }>().code).toBe('NOT_FOUND');
    const unknownDelete = await app.inject({ method: 'DELETE', url: `/rooms/${randomUUID()}/photo`, headers: admin });
    expect(unknownDelete.statusCode).toBe(404);

    expect((await upload(app, room.id, JPEG, {} as { authorization: string })).statusCode).toBe(401);
    expect((await app.inject({ method: 'DELETE', url: `/rooms/${room.id}/photo` })).statusCode).toBe(401);

    expect((await upload(app, room.id, JPEG, staff1)).statusCode).toBe(403);
    expect((await app.inject({ method: 'DELETE', url: `/rooms/${room.id}/photo`, headers: staff1 })).statusCode).toBe(403);
    expect(await objectsOf(room.id)).toEqual([]);
  });

  it('compensates: if linking fails after the upload, the uploaded object is removed', async () => {
    const real = createClientFactory({ SUPABASE_URL: stack().url, SUPABASE_ANON_KEY: stack().anonKey, DB_TIMEOUT_MS: 5000 });
    const failing: ClientFactory = {
      anon: () => real.anon(),
      user: (token) => {
        const client = real.user(token);
        const original = client.rpc.bind(client);
        const rpc = ((fn: string, args?: unknown) =>
          fn === 'set_room_photo'
            ? Promise.resolve({ data: null, error: { code: 'P0001', message: 'ROOM_NOT_FOUND', details: '', hint: '' }, count: null, status: 400, statusText: 'Bad Request' })
            : original(fn as never, args as never)) as unknown as Db['rpc'];
        return Object.assign(client, { rpc });
      },
    };
    const brokenApp = await integrationApp(failing);
    try {
      const room = await createRoom();
      const response = await upload(brokenApp, room.id);
      expect(response.statusCode).toBe(404);
      expect(await objectsOf(room.id)).toEqual([]);
      expect(await storedPath(room.id)).toBeNull();
    } finally {
      await brokenApp.close();
    }
  });
});
