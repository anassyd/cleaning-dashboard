import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bearer, integrationApp, stack } from '../helpers/app.js';

/**
 * D-51: per-room checklists. Uses a room already assigned to staff1 and resets it to the default
 * at the end. Published versions and their audit entries are immutable by design (D-37, audit
 * chain), so they stay until the next local `supabase db reset`.
 */
interface Checklist {
  items: { key: string; label: string }[];
  version: number;
  templateVersion: number | null;
  isCustom: boolean;
}
interface MyRooms {
  checklistVersion: number;
  items: { room: { id: string }; checklistVersion?: number; checklistTemplate?: { key: string; label: string }[] }[];
}

let app: FastifyInstance;
let admin: { authorization: string };
let staff: { authorization: string };
let roomId: string;

beforeAll(async () => {
  app = await integrationApp();
  admin = bearer(stack().admin.token);
  staff = bearer(stack().staff1.token);
  const mine = (await app.inject({ method: 'GET', url: '/rooms/my', headers: staff })).json<MyRooms>();
  const first = mine.items[0];
  if (!first) throw new Error('staff1 has no rooms today (run the seed)');
  roomId = first.room.id;
});

afterAll(async () => {
  await app.inject({ method: 'PUT', url: `/rooms/${roomId}/checklist`, headers: admin, payload: { items: [] } });
  await app.close();
});

describe('per-room checklist', () => {
  it('publishes a room checklist, serves it to staff, validates scans against it, and resets', async () => {
    await app.inject({ method: 'PUT', url: `/rooms/${roomId}/checklist`, headers: admin, payload: { items: [] } });
    const before = (await app.inject({ method: 'GET', url: `/rooms/${roomId}/checklist`, headers: admin })).json<Checklist>();
    expect(before.isCustom).toBe(false);

    const put = await app.inject({
      method: 'PUT',
      url: `/rooms/${roomId}/checklist`,
      headers: admin,
      payload: { items: [{ label: ' Empty the bins ' }, { label: 'Mop the floor' }] },
    });
    expect(put.statusCode).toBe(200);
    const custom = put.json<Checklist>();
    expect(custom).toMatchObject({ isCustom: true, items: [{ key: 'item_1', label: 'Empty the bins' }, { key: 'item_2', label: 'Mop the floor' }] });

    const mine = (await app.inject({ method: 'GET', url: '/rooms/my', headers: staff })).json<MyRooms>();
    const item = mine.items.find((entry) => entry.room.id === roomId);
    expect(item?.checklistVersion).toBe(custom.templateVersion);
    expect(item?.checklistTemplate?.map((entry) => entry.label)).toEqual(['Empty the bins', 'Mop the floor']);

    const room = (await app.inject({ method: 'GET', url: `/rooms/${roomId}`, headers: admin })).json<{ qrToken: string }>();
    const scan = await app.inject({
      method: 'POST',
      url: '/scans',
      headers: staff,
      payload: {
        scanId: randomUUID(),
        qrToken: room.qrToken,
        scannedAt: new Date().toISOString(),
        checklistVersion: custom.templateVersion,
        checklist: [{ key: 'item_1', label: 'Empty the bins', checked: true }],
      },
    });
    expect(scan.statusCode).toBe(201);
    expect(scan.json<{ scan: { checklistVersion: number } }>().scan.checklistVersion).toBe(custom.templateVersion);

    const reset = (await app.inject({ method: 'PUT', url: `/rooms/${roomId}/checklist`, headers: admin, payload: { items: [] } })).json<Checklist>();
    expect(reset.isCustom).toBe(false);
    expect(reset.templateVersion).toBe(mine.checklistVersion);
  });

  it('rejects a bad body (400), staff (403), no token (401) and an unknown room (404)', async () => {
    const url = `/rooms/${roomId}/checklist`;
    expect((await app.inject({ method: 'PUT', url, headers: admin, payload: { items: [{ label: '' }] } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'PUT', url, headers: admin, payload: { items: [], extra: 1 } })).statusCode).toBe(400);
    const tooMany = Array.from({ length: 21 }, (_, index) => ({ label: `Task ${index}` }));
    expect((await app.inject({ method: 'PUT', url, headers: admin, payload: { items: tooMany } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url, headers: staff })).statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: `/rooms/${randomUUID()}/checklist`, headers: admin })).statusCode).toBe(404);
  });
});
