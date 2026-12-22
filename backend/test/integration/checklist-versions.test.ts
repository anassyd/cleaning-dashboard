import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bearer, dbAs, integrationApp, stack, unique } from '../helpers/app.js';

/**
 * Q-37 / D-37: the checklist template changes while scans are still queued offline. Those scans
 * carry the version they were made with, and they must sync. Nothing is forced to match the
 * current template. The original items are published again at the end, so other tests see the
 * same template content.
 */
interface TemplateItem {
  key: string;
  label: string;
}

let app: FastifyInstance;
let staff: { authorization: string };
let roomToken: string;
let originalItems: TemplateItem[];

function scan(extra: Record<string, unknown>): Record<string, unknown> {
  // After the fresh room's creation (D-15), with a margin for clock drift.
  return { scanId: randomUUID(), qrToken: roomToken, scannedAt: new Date(Date.now() + 30_000).toISOString(), ...extra };
}

async function publish(items: TemplateItem[]): Promise<number> {
  const { data, error } = await dbAs(stack().admin.token).rpc('publish_checklist_template', {
    // Plain object literals: assignable to the generated Json type (an interface is not).
    p_items: items.map(({ key, label }) => ({ key, label })),
  });
  if (error) throw new Error(`publish failed: ${error.message}`);
  return data;
}

beforeAll(async () => {
  app = await integrationApp();
  staff = bearer(stack().staff1.token);
  const admin = bearer(stack().admin.token);
  const room = (await app.inject({ method: 'POST', url: '/rooms', headers: admin, payload: { name: `Checklist ${unique()}`, floor: 4 } })).json<{ id: string; qrToken: string }>();
  await app.inject({
    method: 'POST',
    url: `/rooms/${room.id}/schedules`,
    headers: admin,
    payload: { assignedTo: stack().staff1.id, frequency: 'daily', windowStart: '00:00', windowEnd: '23:59' },
  });
  roomToken = room.qrToken;
  originalItems = (await app.inject({ method: 'GET', url: '/rooms/my', headers: staff })).json<{ checklistTemplate: TemplateItem[] }>().checklistTemplate;
});

afterAll(async () => {
  // Publish the original items again (a new version with the same content).
  await publish(originalItems);
  await app.close();
});

describe('a template change while scans are queued offline', () => {
  it('syncs scans made with the old version, checks new scans against the new version', async () => {
    // 1) The device is online: it gets the current version and its items.
    const before = (await app.inject({ method: 'GET', url: '/rooms/my', headers: staff })).json<{ checklistVersion: number; checklistTemplate: TemplateItem[] }>();
    const oldVersion = before.checklistVersion;
    const removed = before.checklistTemplate[before.checklistTemplate.length - 1];
    if (!removed) throw new Error('template is empty');

    // 2) Offline: a scan is queued with the old version, including the item that will be removed.
    const queued = scan({ checklistVersion: oldVersion, checklist: before.checklistTemplate.map((entry) => ({ ...entry, checked: true })) });

    // 3) Meanwhile an admin publishes a new template without that item, plus a new one.
    const newItems = [...before.checklistTemplate.filter((entry) => entry.key !== removed.key), { key: 'windows_cleaned', label: 'Windows cleaned' }];
    const newVersion = await publish(newItems);
    expect(newVersion).toBeGreaterThan(oldVersion);

    const after = (await app.inject({ method: 'GET', url: '/rooms/my', headers: staff })).json<{ checklistVersion: number; checklistTemplate: TemplateItem[] }>();
    expect(after.checklistVersion).toBe(newVersion);
    expect(after.checklistTemplate.map((entry) => entry.key)).not.toContain(removed.key);

    // 4) Back online: the queue syncs together with new scans.
    const fresh = scan({ checklistVersion: newVersion, checklist: [{ key: 'windows_cleaned', label: 'Windows cleaned', checked: true }] });
    const wrongForNew = scan({ checklistVersion: newVersion, checklist: [{ ...removed, checked: true }] });
    const unknownVersion = scan({ checklistVersion: 999_999, checklist: [{ key: 'floor_mopped', label: 'Floor mopped', checked: true }] });
    const response = await app.inject({ method: 'POST', url: '/scans/sync', headers: staff, payload: { scans: [queued, fresh, wrongForNew, unknownVersion] } });
    expect(response.statusCode).toBe(200);
    const results = response.json<{ results: { scanId: string; result: string; scan?: { checklistVersion: number | null; checklist: { key: string }[] | null }; error?: { code: string } }[] }>().results;
    const resultFor = (body: Record<string, unknown>) => results.find((result) => result.scanId === body.scanId);

    expect(resultFor(queued)?.result).toBe('created');
    expect(resultFor(queued)?.scan?.checklistVersion).toBe(oldVersion);
    expect(resultFor(queued)?.scan?.checklist?.map((entry) => entry.key)).toContain(removed.key);

    expect(resultFor(fresh)?.result).toBe('created');
    expect(resultFor(fresh)?.scan?.checklistVersion).toBe(newVersion);

    expect(resultFor(wrongForNew)).toMatchObject({ result: 'rejected', error: { code: 'VALIDATION_FAILED' } });
    expect(resultFor(unknownVersion)).toMatchObject({ result: 'rejected', error: { code: 'VALIDATION_FAILED' } });

    // 5) A single POST with the old version still works after the change.
    const single = await app.inject({ method: 'POST', url: '/scans', headers: staff, payload: scan({ checklistVersion: oldVersion, checklist: [{ ...removed, checked: false }] }) });
    expect(single.statusCode).toBe(201);
    expect(single.json<{ scan: { checklistVersion: number } }>().scan.checklistVersion).toBe(oldVersion);

    // 6) The proof: the stored snapshot is unchanged and the chain is still valid.
    const audit = await app.inject({ method: 'GET', url: '/audit/verify', headers: bearer(stack().admin.token) });
    expect(audit.json<{ valid: boolean }>().valid).toBe(true);
  });

  it('a POST with an item that isn\'t in its declared version names the field', async () => {
    const before = (await app.inject({ method: 'GET', url: '/rooms/my', headers: staff })).json<{ checklistVersion: number }>();
    const response = await app.inject({
      method: 'POST',
      url: '/scans',
      headers: staff,
      payload: scan({ checklistVersion: before.checklistVersion, checklist: [{ key: 'not_in_any_template', label: 'X', checked: true }] }),
    });
    expect(response.statusCode).toBe(400);
    expect(response.json<{ details: { path: string }[] }>().details[0]?.path).toBe('checklist.0.key');
  });

  it('staff cannot publish a template', async () => {
    const { error } = await dbAs(stack().staff1.token).rpc('publish_checklist_template', { p_items: [{ key: 'x', label: 'X' }] });
    expect(error?.message).toBe('FORBIDDEN');
  });
});
