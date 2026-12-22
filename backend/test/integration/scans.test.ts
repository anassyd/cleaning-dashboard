import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bearer, dbAs, integrationApp, stack, unique } from '../helpers/app.js';

let app: FastifyInstance;
let admin: { authorization: string };
let staff1: { authorization: string };
let staff2: { authorization: string };
let assignedToken: string;
let unassignedToken: string;
let assignedRoomId: string;
let seededToken: string;

function scan(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  // A fresh room's token is valid from its creation (D-15). Scan a little after now; the 30 s margin absorbs
  // clock drift between Docker and the host and stays inside the 5-minute future tolerance.
  return { scanId: randomUUID(), qrToken: assignedToken, scannedAt: new Date(Date.now() + 30_000).toISOString(), ...overrides };
}

beforeAll(async () => {
  app = await integrationApp();
  admin = bearer(stack().admin.token);
  staff1 = bearer(stack().staff1.token);
  staff2 = bearer(stack().staff2.token);

  // A room scheduled for staff 1 only, and a room with no schedule at all (deterministic fixtures).
  const assigned = (await app.inject({ method: 'POST', url: '/rooms', headers: admin, payload: { name: `Scan ${unique()}`, floor: 7 } })).json<{ id: string; qrToken: string }>();
  await app.inject({
    method: 'POST',
    url: `/rooms/${assigned.id}/schedules`,
    headers: admin,
    payload: { assignedTo: stack().staff1.id, frequency: 'daily', windowStart: '00:00', windowEnd: '23:59' },
  });
  const unassigned = (await app.inject({ method: 'POST', url: '/rooms', headers: admin, payload: { name: `Free ${unique()}`, floor: 7 } })).json<{ qrToken: string }>();
  assignedToken = assigned.qrToken;
  assignedRoomId = assigned.id;
  unassignedToken = unassigned.qrToken;

  // A seeded room staff 1 is scheduled for: its token has been valid for 8 days, so time bounds can be tested.
  // Not Room 105: the seed rotated its QR two days ago, so its current token is younger than 8 days.
  const mine = (await app.inject({ method: 'GET', url: '/rooms/my', headers: staff1 })).json<{ items: { room: { id: string; name: string } }[] }>();
  const seededRoomId = mine.items.find((item) => item.room.name.startsWith('Room ') && item.room.name !== 'Room 105')?.room.id ?? '';
  seededToken = (await app.inject({ method: 'GET', url: `/rooms/${seededRoomId}`, headers: admin })).json<{ qrToken: string }>().qrToken;
});
afterAll(async () => {
  await app.close();
});

describe('POST /scans', () => {
  it('creates a scan (201), then returns the same scan as a duplicate (200)', async () => {
    const body = scan({ checklist: [{ key: 'floor_mopped', label: 'Floor mopped', checked: true }] });
    const first = await app.inject({ method: 'POST', url: '/scans', headers: staff1, payload: body });
    expect(first.statusCode).toBe(201);
    const created = first.json<{ result: string; scan: { id: string; room: { id: string }; user: { id: string }; withinWindow: boolean; photoUrl: null; checklist: unknown[] } }>();
    expect(created.result).toBe('created');
    expect(created.scan).toMatchObject({ id: body.scanId, room: { id: assignedRoomId }, user: { id: stack().staff1.id }, withinWindow: true, photoUrl: null });
    expect(created.scan.checklist).toHaveLength(1);

    const again = await app.inject({ method: 'POST', url: '/scans', headers: staff1, payload: { ...body, checklist: [] } });
    expect(again.statusCode).toBe(200);
    expect(again.json<{ result: string; scan: { id: string; checklist: unknown[] } }>()).toMatchObject({ result: 'duplicate', scan: { id: body.scanId } });
    // First write wins: the second body's checklist didn't change the stored scan.
    expect(again.json<{ scan: { checklist: unknown[] } }>().scan.checklist).toHaveLength(1);
  });

  it('20 parallel requests with one scanId: exactly one 201, nineteen 200, one row, one audit entry', async () => {
    const body = scan();
    const responses = await Promise.all(Array.from({ length: 20 }, () => app.inject({ method: 'POST', url: '/scans', headers: staff1, payload: body })));
    const statuses = responses.map((response) => response.statusCode);
    expect(statuses.filter((status) => status === 201)).toHaveLength(1);
    expect(statuses.filter((status) => status === 200)).toHaveLength(19);

    const db = dbAs(stack().admin.token);
    expect((await db.from('scans').select('id').eq('id', String(body.scanId))).data).toHaveLength(1);
    expect((await db.from('audit_log').select('id').eq('scan_id', String(body.scanId))).data).toHaveLength(1);
  });

  it('flags a device clock that is more than 2 minutes off, but keeps the scan (D-17)', async () => {
    const response = await app.inject({ method: 'POST', url: '/scans', headers: staff1, payload: scan({ clientClockOffsetMs: 180_000 }) });
    expect(response.statusCode).toBe(201);
    expect(response.json<{ scan: { clockSuspicious: boolean } }>().scan.clockSuspicious).toBe(true);
  });

  it('maps the domain errors: bad token 422, time out of range 422, not assigned 403, reused id 409', async () => {
    const badToken = await app.inject({ method: 'POST', url: '/scans', headers: staff1, payload: scan({ qrToken: 'x'.repeat(43) }) });
    expect(badToken.statusCode).toBe(422);
    expect(badToken.json<{ code: string }>().code).toBe('QR_TOKEN_INVALID');

    const future = await app.inject({ method: 'POST', url: '/scans', headers: staff1, payload: scan({ scannedAt: new Date(Date.now() + 10 * 60_000).toISOString() }) });
    expect(future.json()).toMatchObject({ statusCode: 422, code: 'SCANNED_AT_OUT_OF_RANGE' });
    // Token validity is checked before the time window (record_scan step order), so use a token that was
    // already valid 8 days ago.
    const old = await app.inject({ method: 'POST', url: '/scans', headers: staff1, payload: scan({ qrToken: seededToken, scannedAt: new Date(Date.now() - 8 * 86_400_000).toISOString() }) });
    expect(old.json<{ code: string }>().code).toBe('SCANNED_AT_OUT_OF_RANGE');

    const notAssigned = await app.inject({ method: 'POST', url: '/scans', headers: staff1, payload: scan({ qrToken: unassignedToken }) });
    expect(notAssigned.json()).toMatchObject({ statusCode: 403, code: 'ROOM_NOT_ASSIGNED' });

    const owned = scan();
    await app.inject({ method: 'POST', url: '/scans', headers: staff1, payload: owned });
    const reused = await app.inject({ method: 'POST', url: '/scans', headers: staff2, payload: owned });
    expect(reused.json()).toMatchObject({ statusCode: 409, code: 'SCAN_ID_CONFLICT' });
  });

  it('checks checklist keys against the configured template', async () => {
    const unknownKey = await app.inject({ method: 'POST', url: '/scans', headers: staff1, payload: scan({ checklist: [{ key: 'polish_ceiling', label: 'X', checked: true }] }) });
    expect(unknownKey.statusCode).toBe(400);
    expect(unknownKey.json<{ details: { path: string }[] }>().details[0]?.path).toBe('checklist.0.key');
    const repeated = await app.inject({
      method: 'POST',
      url: '/scans',
      headers: staff1,
      payload: scan({ checklist: [{ key: 'bins_emptied', label: 'B', checked: true }, { key: 'bins_emptied', label: 'B', checked: false }] }),
    });
    expect(repeated.statusCode).toBe(400);
  });

  it('validates the body and refuses server-controlled fields', async () => {
    expect((await app.inject({ method: 'POST', url: '/scans', headers: staff1, payload: scan({ userId: stack().staff2.id }) })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/scans', headers: staff1, payload: scan({ scanId: 'not-a-uuid' }) })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/scans', headers: staff1, payload: scan({ scannedAt: '2026-12-20 10:00' }) })).statusCode).toBe(400);
  });

  it('is for staff only', async () => {
    expect((await app.inject({ method: 'POST', url: '/scans', payload: scan() })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/scans', headers: admin, payload: scan() })).statusCode).toBe(403);
  });
});

describe('POST /scans/sync', () => {
  it('reports each item on its own; one bad item never blocks the others', async () => {
    const good = scan();
    const now = Date.now();
    const items = [
      good,
      { ...good, scannedAt: new Date(now + 40_000).toISOString() },
      scan({ qrToken: 'y'.repeat(43) }),
      scan({ qrToken: unassignedToken }),
      scan({ scannedAt: new Date(now + 10 * 60_000).toISOString() }),
      scan({ checklist: [{ key: 'nope', label: 'Nope', checked: true }] }),
    ];
    const response = await app.inject({ method: 'POST', url: '/scans/sync', headers: staff1, payload: { scans: items } });
    expect(response.statusCode).toBe(200);
    const body = response.json<{ results: { scanId: string; result: string; error?: { code: string; statusCode: number; error: string } }[]; serverTime: string }>();
    expect(body.results).toHaveLength(6);
    expect(Date.parse(body.serverTime)).not.toBeNaN();

    const byOutcome = (code: string) => body.results.find((result) => result.error?.code === code);
    expect(body.results.filter((result) => result.scanId === good.scanId).map((result) => result.result).sort()).toEqual(['created', 'duplicate']);
    expect(byOutcome('QR_TOKEN_INVALID')).toMatchObject({ result: 'rejected', error: { statusCode: 422, error: 'Unprocessable Entity' } });
    expect(byOutcome('ROOM_NOT_ASSIGNED')?.error?.statusCode).toBe(403);
    expect(byOutcome('SCANNED_AT_OUT_OF_RANGE')?.error?.statusCode).toBe(422);
    expect(byOutcome('VALIDATION_FAILED')?.error?.statusCode).toBe(400);

    // Retrying the whole batch is safe: the created scan comes back as a duplicate, nothing new is written.
    const retry = await app.inject({ method: 'POST', url: '/scans/sync', headers: staff1, payload: { scans: items } });
    const retried = retry.json<{ results: { scanId: string; result: string }[] }>().results.filter((result) => result.scanId === good.scanId);
    expect(retried.every((result) => result.result === 'duplicate')).toBe(true);
    expect((await dbAs(stack().admin.token).from('audit_log').select('id').eq('scan_id', String(good.scanId))).data).toHaveLength(1);
  });

  it('accepts 1–100 items', async () => {
    expect((await app.inject({ method: 'POST', url: '/scans/sync', headers: staff1, payload: { scans: [] } })).statusCode).toBe(400);
    const tooMany = Array.from({ length: 101 }, () => scan());
    expect((await app.inject({ method: 'POST', url: '/scans/sync', headers: staff1, payload: { scans: tooMany } })).statusCode).toBe(400);
  });

  it('is for staff only', async () => {
    expect((await app.inject({ method: 'POST', url: '/scans/sync', headers: admin, payload: { scans: [scan()] } })).statusCode).toBe(403);
  });
});

describe('scan history', () => {
  it('GET /scans/my: own scans only, newest first, paginated', async () => {
    const response = await app.inject({ method: 'GET', url: '/scans/my?page=1&pageSize=5', headers: staff1 });
    expect(response.statusCode).toBe(200);
    const body = response.json<{ items: { scannedAt: string; user: { id: string } }[]; total: number; pageSize: number }>();
    expect(body.pageSize).toBe(5);
    expect(body.items.length).toBeLessThanOrEqual(5);
    expect(body.items.every((item) => item.user.id === stack().staff1.id)).toBe(true);
    const times = body.items.map((item) => Date.parse(item.scannedAt));
    expect([...times].sort((a, b) => b - a)).toEqual(times);
  });

  it('GET /scans (admin): filters by room and by staff, and checks the period', async () => {
    const byRoom = await app.inject({ method: 'GET', url: `/scans?roomId=${assignedRoomId}&pageSize=100`, headers: admin });
    expect(byRoom.statusCode).toBe(200);
    const items = byRoom.json<{ items: { room: { id: string } }[] }>().items;
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((item) => item.room.id === assignedRoomId)).toBe(true);

    const byUser = await app.inject({ method: 'GET', url: `/scans?userId=${stack().staff2.id}&pageSize=100`, headers: admin });
    expect(byUser.json<{ items: { user: { id: string } }[] }>().items.every((item) => item.user.id === stack().staff2.id)).toBe(true);

    expect((await app.inject({ method: 'GET', url: '/scans?from=2026-12-20&to=2026-12-01', headers: admin })).statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: '/scans', headers: staff1 })).statusCode).toBe(403);
  });
});
