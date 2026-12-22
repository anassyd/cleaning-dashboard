import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bearer, dbAs, integrationApp, stack, unique } from '../helpers/app.js';

let app: FastifyInstance;
let admin: { authorization: string };
let staff: { authorization: string };

beforeAll(async () => {
  app = await integrationApp();
  admin = bearer(stack().admin.token);
  staff = bearer(stack().staff1.token);
});
afterAll(async () => {
  await app.close();
});

async function createRoom(name = `Test ${unique()}`, floor = 9): Promise<{ id: string; qrToken: string; name: string }> {
  const response = await app.inject({ method: 'POST', url: '/rooms', headers: admin, payload: { name, floor } });
  expect(response.statusCode).toBe(201);
  return response.json<{ id: string; qrToken: string; name: string }>();
}

describe('GET /rooms/my (staff)', () => {
  it('returns today\'s occurrences with a token hash and never the token', async () => {
    const response = await app.inject({ method: 'GET', url: '/rooms/my', headers: staff });
    expect(response.statusCode).toBe(200);
    const body = response.json<{ date: string; timezone: string; checklistTemplate: unknown[]; items: { qrTokenHash: string; status: string }[] }>();
    expect(body.timezone).toBe('Africa/Cairo');
    expect(body.checklistTemplate).toHaveLength(4);
    expect(body.items.length).toBeGreaterThan(0);
    for (const item of body.items) {
      expect(item.qrTokenHash).toMatch(/^[0-9a-f]{64}$/);
      expect(['due', 'done', 'overdue', 'missed']).toContain(item.status);
    }
    expect(response.body).not.toMatch(/qrToken"/);
  });

  it('filters by floor and status', async () => {
    const all = (await app.inject({ method: 'GET', url: '/rooms/my', headers: staff })).json<{ items: { room: { floor: number } }[] }>();
    const floor = all.items[0]?.room.floor ?? 1;
    const filtered = await app.inject({ method: 'GET', url: `/rooms/my?floor=${floor}`, headers: staff });
    expect(filtered.json<{ items: { room: { floor: number } }[] }>().items.every((item) => item.room.floor === floor)).toBe(true);
    const done = await app.inject({ method: 'GET', url: '/rooms/my?status=done', headers: staff });
    expect(done.json<{ items: { status: string }[] }>().items.every((item) => item.status === 'done')).toBe(true);
  });

  it('accepts yesterday but refuses a date further away (400)', async () => {
    const today = (await app.inject({ method: 'GET', url: '/rooms/my', headers: staff })).json<{ date: string }>().date;
    const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
    expect((await app.inject({ method: 'GET', url: `/rooms/my?date=${yesterday}`, headers: staff })).statusCode).toBe(200);
    const far = await app.inject({ method: 'GET', url: '/rooms/my?date=2020-01-01', headers: staff });
    expect(far.statusCode).toBe(400);
    expect(far.json<{ details: { path: string }[] }>().details[0]?.path).toBe('querystring.date');
  });

  it('refuses unknown query parameters and admins', async () => {
    expect((await app.inject({ method: 'GET', url: '/rooms/my?evil=1', headers: staff })).statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: '/rooms/my', headers: admin })).statusCode).toBe(403);
  });
});

describe('rooms (admin)', () => {
  it('lists rooms with tokens, paginated, active only by default', async () => {
    const response = await app.inject({ method: 'GET', url: '/rooms?page=1&pageSize=5', headers: admin });
    expect(response.statusCode).toBe(200);
    const body = response.json<{ items: { qrToken: string; qrPayload: string; isActive: boolean }[]; page: number; pageSize: number; total: number }>();
    expect(body.items).toHaveLength(5);
    expect(body.pageSize).toBe(5);
    expect(body.total).toBeGreaterThanOrEqual(12);
    for (const room of body.items) {
      expect(room.qrPayload).toBe(`cpm:v1:${room.qrToken}`);
      expect(room.isActive).toBe(true);
    }
  });

  it('searches literally (wildcards are not patterns)', async () => {
    const response = await app.inject({ method: 'GET', url: `/rooms?search=${encodeURIComponent('%')}`, headers: admin });
    expect(response.statusCode).toBe(200);
    expect(response.json<{ total: number }>().total).toBe(0);
  });

  it('caps the page size at 100', async () => {
    expect((await app.inject({ method: 'GET', url: '/rooms?pageSize=500', headers: admin })).statusCode).toBe(400);
  });

  it('creates a room with a server-generated token, and refuses a duplicate name on the same floor', async () => {
    const name = `Dup ${unique()}`;
    const room = await createRoom(name, 8);
    expect(room.qrToken.length).toBeGreaterThanOrEqual(40);
    const again = await app.inject({ method: 'POST', url: '/rooms', headers: admin, payload: { name: name.toUpperCase(), floor: 8 } });
    expect(again.statusCode).toBe(409);
    expect(again.json<{ code: string }>().code).toBe('ROOM_NAME_TAKEN');
  });

  it('refuses a client-chosen token or id', async () => {
    const response = await app.inject({ method: 'POST', url: '/rooms', headers: admin, payload: { name: `X ${unique()}`, floor: 1, qrToken: 'mine' } });
    expect(response.statusCode).toBe(400);
  });

  it('updates a room and rotates its QR token (audited)', async () => {
    const room = await createRoom();
    const renamed = await app.inject({ method: 'PATCH', url: `/rooms/${room.id}`, headers: admin, payload: { name: `${room.name} B` } });
    expect(renamed.statusCode).toBe(200);
    expect(renamed.json<{ name: string; qrToken: string }>()).toMatchObject({ name: `${room.name} B`, qrToken: room.qrToken });

    const rotated = await app.inject({ method: 'PATCH', url: `/rooms/${room.id}`, headers: admin, payload: { regenerateQr: true } });
    expect(rotated.statusCode).toBe(200);
    expect(rotated.json<{ qrToken: string }>().qrToken).not.toBe(room.qrToken);

    const audit = await dbAs(stack().admin.token).from('audit_log').select('action').eq('action', 'qr_regenerated').eq('payload->>room_id', room.id);
    expect(audit.data).toHaveLength(1);
  });

  it('answers 404 for an unknown room and 400 for an empty patch', async () => {
    const missing = '00000000-0000-4000-8000-000000000000';
    expect((await app.inject({ method: 'PATCH', url: `/rooms/${missing}`, headers: admin, payload: { name: 'X' } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: `/rooms/${missing}`, headers: admin })).statusCode).toBe(404);
    expect((await app.inject({ method: 'PATCH', url: `/rooms/${missing}`, headers: admin, payload: {} })).statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: '/rooms/not-a-uuid', headers: admin })).statusCode).toBe(400);
  });

  it('keeps staff and anonymous callers out', async () => {
    expect((await app.inject({ method: 'GET', url: '/rooms', headers: staff })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: '/rooms', headers: staff, payload: { name: 'X', floor: 1 } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: '/rooms' })).statusCode).toBe(401);
  });
});

describe('schedules (admin)', () => {
  it('adds a weekly schedule, and validates days, windows and the assignee', async () => {
    const room = await createRoom();
    const ok = await app.inject({
      method: 'POST',
      url: `/rooms/${room.id}/schedules`,
      headers: admin,
      payload: { assignedTo: stack().staff1.id, frequency: 'weekly', daysOfWeek: [1, 3, 5], windowStart: '08:00', windowEnd: '09:00' },
    });
    expect(ok.statusCode).toBe(201);
    expect(ok.json()).toMatchObject({ roomId: room.id, frequency: 'weekly', daysOfWeek: [1, 3, 5], windowStart: '08:00', assignedTo: { id: stack().staff1.id } });

    const noDays = await app.inject({ method: 'POST', url: `/rooms/${room.id}/schedules`, headers: admin, payload: { assignedTo: stack().staff1.id, frequency: 'weekly', windowStart: '08:00', windowEnd: '09:00' } });
    expect(noDays.statusCode).toBe(400);
    const overnight = await app.inject({ method: 'POST', url: `/rooms/${room.id}/schedules`, headers: admin, payload: { assignedTo: stack().staff1.id, frequency: 'daily', windowStart: '22:00', windowEnd: '02:00' } });
    expect(overnight.statusCode).toBe(400);
    const toAdmin = await app.inject({ method: 'POST', url: `/rooms/${room.id}/schedules`, headers: admin, payload: { assignedTo: stack().admin.id, frequency: 'daily', windowStart: '08:00', windowEnd: '09:00' } });
    expect(toAdmin.statusCode).toBe(400);
    expect(toAdmin.json<{ code: string }>().code).toBe('ASSIGNEE_NOT_STAFF');
  });

  it('refuses a schedule for an unknown or inactive room', async () => {
    const payload = { assignedTo: stack().staff1.id, frequency: 'daily', windowStart: '08:00', windowEnd: '09:00' };
    expect((await app.inject({ method: 'POST', url: '/rooms/00000000-0000-4000-8000-000000000000/schedules', headers: admin, payload })).statusCode).toBe(404);
    const room = await createRoom();
    await app.inject({ method: 'PATCH', url: `/rooms/${room.id}`, headers: admin, payload: { isActive: false } });
    const inactive = await app.inject({ method: 'POST', url: `/rooms/${room.id}/schedules`, headers: admin, payload });
    expect(inactive.statusCode).toBe(409);
    expect(inactive.json<{ code: string }>().code).toBe('ROOM_INACTIVE');
  });

  it('deactivates in place, and replaces the schedule when the window changes (D-12)', async () => {
    const room = await createRoom();
    const created = (
      await app.inject({ method: 'POST', url: `/rooms/${room.id}/schedules`, headers: admin, payload: { assignedTo: stack().staff1.id, frequency: 'daily', windowStart: '08:00', windowEnd: '09:00' } })
    ).json<{ id: string }>();

    const deactivated = await app.inject({ method: 'PATCH', url: `/schedules/${created.id}`, headers: admin, payload: { isActive: false } });
    expect(deactivated.statusCode).toBe(200);
    expect(deactivated.json()).toMatchObject({ id: created.id, isActive: false });

    const reactivated = await app.inject({ method: 'PATCH', url: `/schedules/${created.id}`, headers: admin, payload: { isActive: true } });
    expect(reactivated.json()).toMatchObject({ id: created.id, isActive: true });

    const moved = await app.inject({ method: 'PATCH', url: `/schedules/${created.id}`, headers: admin, payload: { windowStart: '10:00', windowEnd: '11:00' } });
    expect(moved.statusCode).toBe(200);
    const replacement = moved.json<{ id: string; windowStart: string; isActive: boolean }>();
    expect(replacement.id).not.toBe(created.id);
    expect(replacement).toMatchObject({ windowStart: '10:00', isActive: true });

    const detail = (await app.inject({ method: 'GET', url: `/rooms/${room.id}`, headers: admin })).json<{ schedulesCount: number; schedules: { id: string; isActive: boolean }[] }>();
    expect(detail.schedulesCount).toBe(1);
    expect(detail.schedules.find((schedule) => schedule.id === created.id)?.isActive).toBe(false);
  });

  it('switching to daily clears the days; an invalid merged schedule is refused', async () => {
    const room = await createRoom();
    const created = (
      await app.inject({ method: 'POST', url: `/rooms/${room.id}/schedules`, headers: admin, payload: { assignedTo: stack().staff1.id, frequency: 'weekly', daysOfWeek: [2], windowStart: '08:00', windowEnd: '09:00' } })
    ).json<{ id: string }>();
    const daily = await app.inject({ method: 'PATCH', url: `/schedules/${created.id}`, headers: admin, payload: { frequency: 'daily' } });
    expect(daily.json()).toMatchObject({ frequency: 'daily', daysOfWeek: null });

    const backwards = await app.inject({ method: 'PATCH', url: `/schedules/${daily.json<{ id: string }>().id}`, headers: admin, payload: { windowEnd: '07:00' } });
    expect(backwards.statusCode).toBe(400);
    expect(backwards.json<{ details: { path: string }[] }>().details[0]?.path).toBe('windowEnd');
  });

  it('answers 404 for an unknown schedule and 403 for staff', async () => {
    expect((await app.inject({ method: 'PATCH', url: '/schedules/00000000-0000-4000-8000-000000000000', headers: admin, payload: { isActive: false } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'PATCH', url: '/schedules/00000000-0000-4000-8000-000000000000', headers: staff, payload: { isActive: false } })).statusCode).toBe(403);
  });
});

describe('GET /staff (admin)', () => {
  it('lists staff with emails, searchable, never admins', async () => {
    const response = await app.inject({ method: 'GET', url: '/staff?search=cleaningplan', headers: admin });
    expect(response.statusCode).toBe(200);
    const items = response.json<{ items: { id: string; email: string }[] }>().items;
    expect(items.map((item) => item.email)).toEqual(expect.arrayContaining(['staff@cleaningplan.test', 'staff2@cleaningplan.test']));
    expect(items.some((item) => item.id === stack().admin.id)).toBe(false);
    expect((await app.inject({ method: 'GET', url: '/staff', headers: staff })).statusCode).toBe(403);
  });
});
