import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, todayIn } from '../../src/lib/time.js';
import { bearer, integrationApp, stack, unique } from '../helpers/app.js';

let app: FastifyInstance;
let admin: { authorization: string };
let staff: { authorization: string };
let today: string;
let room101: string;

beforeAll(async () => {
  app = await integrationApp();
  admin = bearer(stack().admin.token);
  staff = bearer(stack().staff1.token);
  today = todayIn('Africa/Cairo');
  const rooms = (await app.inject({ method: 'GET', url: '/rooms?search=Room%20101', headers: admin })).json<{ items: { id: string; name: string }[] }>();
  const found = rooms.items.find((room) => room.name === 'Room 101');
  if (!found) throw new Error('Seed room "Room 101" is missing. Run npm run db:reset.');
  room101 = found.id;
});
afterAll(async () => {
  await app.close();
});

describe('GET /reports/overdue', () => {
  it('lists missed and overdue occurrences with schedule, room and assignee', async () => {
    const response = await app.inject({ method: 'GET', url: `/reports/overdue?from=${addDays(today, -6)}&to=${today}&pageSize=100`, headers: admin });
    expect(response.statusCode).toBe(200);
    const body = response.json<{ items: { status: string; date: string; room: { name: string }; assignedTo: { name: string }; schedule: { windowStart: string } }[]; total: number }>();
    expect(body.total).toBeGreaterThan(0);
    expect(body.items.some((item) => item.status === 'missed')).toBe(true);
    for (const item of body.items) {
      expect(['missed', 'overdue']).toContain(item.status);
      expect(item.room.name).not.toBe('');
      expect(item.assignedTo.name).not.toBe('');
      expect(item.schedule.windowStart).toMatch(/^\d\d:\d\d$/);
    }
    const dates = body.items.map((item) => item.date);
    expect([...dates].sort().reverse()).toEqual(dates);
  });

  it('filters by status and paginates', async () => {
    const missed = await app.inject({ method: 'GET', url: `/reports/overdue?from=${addDays(today, -6)}&to=${today}&status=missed&pageSize=2`, headers: admin });
    const body = missed.json<{ items: { status: string }[]; pageSize: number; total: number }>();
    expect(body.items.length).toBeLessThanOrEqual(2);
    expect(body.items.every((item) => item.status === 'missed')).toBe(true);
  });

  it('validates the period: required, ordered, at most 93 days', async () => {
    expect((await app.inject({ method: 'GET', url: '/reports/overdue', headers: admin })).statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: `/reports/overdue?from=${today}&to=${addDays(today, -1)}`, headers: admin })).statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: `/reports/overdue?from=${addDays(today, -93)}&to=${today}`, headers: admin })).statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: `/reports/overdue?from=${addDays(today, -92)}&to=${today}`, headers: admin })).statusCode).toBe(200);
  });

  it('is admin-only', async () => {
    expect((await app.inject({ method: 'GET', url: `/reports/overdue?from=${today}&to=${today}`, headers: staff })).statusCode).toBe(403);
  });
});

describe('GET /reports/summary', () => {
  it('returns the KPI counts', async () => {
    const response = await app.inject({ method: 'GET', url: '/reports/summary', headers: admin });
    expect(response.statusCode).toBe(200);
    const body = response.json<{ date: string; cleaningsToday: number; scheduledToday: number; staffOnDuty: number }>();
    expect(body.date).toBe(today);
    expect(body.scheduledToday).toBeGreaterThan(0);
    expect(body.cleaningsToday).toBeLessThanOrEqual(body.scheduledToday);
    expect(body.staffOnDuty).toBeGreaterThan(0);
  });
});

describe('GET /reports/trends', () => {
  it('returns one point per day ending today, with totals and the previous period', async () => {
    const response = await app.inject({ method: 'GET', url: '/reports/trends', headers: admin });
    expect(response.statusCode).toBe(200);
    const body = response.json<{
      days: number;
      from: string;
      to: string;
      series: { date: string; scheduled: number; done: number; late: number; missed: number; onTimeRate: number | null }[];
      totals: { scheduled: number; done: number; late: number; missed: number };
      previous: { scheduled: number };
    }>();
    expect(body.days).toBe(14);
    expect(body.to).toBe(today);
    expect(body.from).toBe(addDays(today, -13));
    expect(body.series).toHaveLength(14);
    expect(body.series.at(-1)?.date).toBe(today);
    for (const point of body.series) expect(point.done + point.late + point.missed).toBeLessThanOrEqual(point.scheduled);
    expect(body.totals.scheduled).toBe(body.series.reduce((sum, point) => sum + point.scheduled, 0));
    expect(body.totals.done).toBeGreaterThan(0);
    expect(typeof body.previous.scheduled).toBe('number');

    const week = await app.inject({ method: 'GET', url: '/reports/trends?days=7', headers: admin });
    expect(week.json<{ series: unknown[] }>().series).toHaveLength(7);
  });

  it('rejects other periods (400), staff (403) and anonymous callers (401)', async () => {
    expect((await app.inject({ method: 'GET', url: '/reports/trends?days=10', headers: admin })).statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: '/reports/trends?days=14&x=1', headers: admin })).statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: '/reports/trends', headers: staff })).statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: '/reports/trends' })).statusCode).toBe(401);
  });
});

describe('GET /reports/proof', () => {
  it('exports CSV with the documented columns, the missed section and the chain anchor', async () => {
    const response = await app.inject({ method: 'GET', url: `/reports/proof?roomId=${room101}&from=${addDays(today, -6)}&to=${today}&format=csv`, headers: admin });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(response.headers['content-disposition']).toBe(`attachment; filename="proof_room-101_${addDays(today, -6)}_${today}.csv"`);
    const lines = response.body.split('\r\n');
    expect(lines[0]).toBe(
      'scan_id,room,floor,staff_name,staff_email,scanned_at_utc,scanned_at_local,synced_at_utc,within_window,checklist_completed,checklist_total,photo,audit_entry_id,audit_hash',
    );
    expect(lines.length).toBeGreaterThan(5);
    expect(response.body).toContain('missed_occurrences');
    expect(response.body).toMatch(/\r\nhead_hash,[0-9a-f]{64}\r\n/);
    expect(response.body).toContain('valid,yes');
  });

  it('neutralises a room name that a spreadsheet would run as a formula', async () => {
    const name = `=HYPERLINK("http://evil.example") ${unique()}`;
    const room = (await app.inject({ method: 'POST', url: '/rooms', headers: admin, payload: { name, floor: 5 } })).json<{ id: string; qrToken: string }>();
    await app.inject({ method: 'POST', url: `/rooms/${room.id}/schedules`, headers: admin, payload: { assignedTo: stack().staff1.id, frequency: 'daily', windowStart: '00:00', windowEnd: '23:59' } });
    await app.inject({ method: 'POST', url: '/scans', headers: staff, payload: { scanId: randomUUID(), qrToken: room.qrToken, scannedAt: new Date(Date.now() + 30_000).toISOString() } });

    const csv = await app.inject({ method: 'GET', url: `/reports/proof?roomId=${room.id}&from=${today}&to=${today}&format=csv`, headers: admin });
    expect(csv.statusCode).toBe(200);
    expect(csv.body).toContain(`"'=HYPERLINK(""http://evil.example"")`);
    expect(csv.body).not.toMatch(/,=HYPERLINK/);
  });

  it('exports a PDF', async () => {
    const response = await app.inject({ method: 'GET', url: `/reports/proof?roomId=${room101}&from=${addDays(today, -6)}&to=${today}&format=pdf`, headers: admin });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe('application/pdf');
    expect(response.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
    expect(response.rawPayload.length).toBeGreaterThan(1500);
  });

  it('validates the query and hides unknown rooms', async () => {
    expect((await app.inject({ method: 'GET', url: `/reports/proof?roomId=${room101}&from=${today}&to=${today}`, headers: admin })).statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: `/reports/proof?roomId=${room101}&from=${today}&to=${today}&format=xlsx`, headers: admin })).statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: `/reports/proof?roomId=${randomUUID()}&from=${today}&to=${today}&format=csv`, headers: admin })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: `/reports/proof?roomId=${room101}&from=${today}&to=${today}&format=csv`, headers: staff })).statusCode).toBe(403);
  });
});

describe('audit', () => {
  it('GET /audit lists entries with actor and room, filterable', async () => {
    const response = await app.inject({ method: 'GET', url: `/audit?roomId=${room101}&pageSize=10`, headers: admin });
    expect(response.statusCode).toBe(200);
    const body = response.json<{ items: { id: number; actor: { name: string }; room: { id: string } | null; hash: string; prevHash: string }[]; total: number }>();
    expect(body.total).toBeGreaterThan(0);
    for (const entry of body.items) {
      expect(entry.room?.id).toBe(room101);
      expect(entry.hash).toMatch(/^[0-9a-f]{64}$/);
      expect(entry.actor.name).not.toBe('');
    }
    const created = await app.inject({ method: 'GET', url: '/audit?action=room_created&pageSize=5', headers: admin });
    expect(created.json<{ items: { action: string }[] }>().items.every((entry) => entry.action === 'room_created')).toBe(true);
    expect((await app.inject({ method: 'GET', url: '/audit?action=deleted_everything', headers: admin })).statusCode).toBe(400);
  });

  it('GET /audit/verify reports a valid chain with its head', async () => {
    const response = await app.inject({ method: 'GET', url: '/audit/verify', headers: admin });
    expect(response.statusCode).toBe(200);
    const body = response.json<{ valid: boolean; headId: number; headHash: string; reason: null }>();
    expect(body).toMatchObject({ valid: true, reason: null });
    expect(body.headHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('is admin-only', async () => {
    expect((await app.inject({ method: 'GET', url: '/audit', headers: staff })).statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: '/audit/verify', headers: staff })).statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: '/audit/verify' })).statusCode).toBe(401);
  });
});

describe('GET /health', () => {
  it('reports the API and the database API as up', async () => {
    const response = await app.inject({ method: 'GET', url: '/health' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok', db: 'ok' });
  });
});
