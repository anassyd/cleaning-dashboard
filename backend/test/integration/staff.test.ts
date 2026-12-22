import { createClient } from '@supabase/supabase-js';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bearer, integrationApp, stack, unique } from '../helpers/app.js';

let app: FastifyInstance;
let appWithoutKey: FastifyInstance;
let admin: { authorization: string };
let staff: { authorization: string };
const createdIds: string[] = [];
const PASSWORD = 'Staff-Test-2026';

interface StaffItem {
  id: string;
  name: string;
  email: string;
  isActive: boolean;
}

beforeAll(async () => {
  if (!stack().serviceRoleKey) throw new Error('supabase status returned no SERVICE_ROLE_KEY');
  app = await integrationApp(undefined, { withAuthAdmin: true });
  appWithoutKey = await integrationApp();
  admin = bearer(stack().admin.token);
  staff = bearer(stack().staff1.token);
});

afterAll(async () => {
  // Keep the local demo clean: remove the Auth users (profiles cascade) this file created.
  const { url, serviceRoleKey } = stack();
  if (serviceRoleKey) {
    const authAdmin = createClient(url, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } }).auth.admin;
    for (const id of createdIds) await authAdmin.deleteUser(id);
  }
  await app.close();
  await appWithoutKey.close();
});

async function createStaff(): Promise<StaffItem> {
  const email = `staff-${unique()}@cleaningplan.test`;
  const response = await app.inject({ method: 'POST', url: '/staff', headers: admin, payload: { name: 'Test Member', email, password: PASSWORD } });
  expect(response.statusCode).toBe(201);
  const item = response.json<StaffItem>();
  createdIds.push(item.id);
  return item;
}

describe('POST /staff', () => {
  it('creates an active staff member who can sign in', async () => {
    const item = await createStaff();
    expect(item).toMatchObject({ name: 'Test Member', isActive: true });
    const login = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: item.email, password: PASSWORD } });
    expect(login.statusCode).toBe(200);
    expect(login.json<{ user: { role: string } }>().user.role).toBe('staff');
  });

  it('refuses a duplicate email (409 USER_EMAIL_TAKEN)', async () => {
    const item = await createStaff();
    const again = await app.inject({ method: 'POST', url: '/staff', headers: admin, payload: { name: 'Dup', email: item.email, password: PASSWORD } });
    expect(again.statusCode).toBe(409);
    expect(again.json<{ code: string }>().code).toBe('USER_EMAIL_TAKEN');
  });

  it('validates the body, requires auth and the admin role', async () => {
    const weak = await app.inject({ method: 'POST', url: '/staff', headers: admin, payload: { name: 'X', email: `w-${unique()}@cleaningplan.test`, password: 'short' } });
    expect(weak.statusCode).toBe(400);
    const extra = await app.inject({
      method: 'POST', url: '/staff', headers: admin,
      payload: { name: 'X', email: `r-${unique()}@cleaningplan.test`, password: PASSWORD, role: 'admin' },
    });
    expect(extra.statusCode).toBe(400);
    const anonymous = await app.inject({ method: 'POST', url: '/staff', payload: { name: 'X', email: `a-${unique()}@cleaningplan.test`, password: PASSWORD } });
    expect(anonymous.statusCode).toBe(401);
    const asStaff = await app.inject({ method: 'POST', url: '/staff', headers: staff, payload: { name: 'X', email: `s-${unique()}@cleaningplan.test`, password: PASSWORD } });
    expect(asStaff.statusCode).toBe(403);
  });

  it('answers 503 STAFF_ADMIN_UNAVAILABLE when the service-role key is not configured', async () => {
    const response = await appWithoutKey.inject({ method: 'POST', url: '/staff', headers: admin, payload: { name: 'X', email: `n-${unique()}@cleaningplan.test`, password: PASSWORD } });
    expect(response.statusCode).toBe(503);
    expect(response.json<{ code: string }>().code).toBe('STAFF_ADMIN_UNAVAILABLE');
    expect((await appWithoutKey.inject({ method: 'GET', url: '/staff', headers: admin })).statusCode).toBe(200);
  });
});

describe('PATCH /staff/:id', () => {
  it('deactivates (no sign-in, hidden by default) and reactivates', async () => {
    const item = await createStaff();

    const off = await app.inject({ method: 'PATCH', url: `/staff/${item.id}`, headers: admin, payload: { isActive: false, name: 'Renamed Member' } });
    expect(off.statusCode).toBe(200);
    expect(off.json<StaffItem>()).toMatchObject({ id: item.id, name: 'Renamed Member', isActive: false });

    const blocked = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: item.email, password: PASSWORD } });
    expect(blocked.statusCode).toBe(401);

    const active = (await app.inject({ method: 'GET', url: '/staff', headers: admin })).json<{ items: StaffItem[] }>();
    expect(active.items.some((s) => s.id === item.id)).toBe(false);
    expect(active.items.every((s) => s.isActive)).toBe(true);
    const all = (await app.inject({ method: 'GET', url: '/staff?includeInactive=true', headers: admin })).json<{ items: StaffItem[] }>();
    expect(all.items.find((s) => s.id === item.id)?.isActive).toBe(false);

    const audit = (await app.inject({ method: 'GET', url: '/audit?pageSize=100', headers: admin })).json<{ items: { action: string }[] }>();
    expect(audit.items.some((entry) => entry.action === 'staff_updated')).toBe(true);

    const on = await app.inject({ method: 'PATCH', url: `/staff/${item.id}`, headers: admin, payload: { isActive: true } });
    expect(on.json<StaffItem>().isActive).toBe(true);
    const login = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: item.email, password: PASSWORD } });
    expect(login.statusCode).toBe(200);
  });

  it('refuses the caller themself or another admin (403), an unknown id (404) and an empty body (400)', async () => {
    const self = await app.inject({ method: 'PATCH', url: `/staff/${stack().admin.id}`, headers: admin, payload: { isActive: false } });
    expect(self.statusCode).toBe(403);
    const unknown = await app.inject({ method: 'PATCH', url: '/staff/00000000-0000-4000-8000-000000000000', headers: admin, payload: { isActive: false } });
    expect(unknown.statusCode).toBe(404);
    const empty = await app.inject({ method: 'PATCH', url: `/staff/${stack().staff2.id}`, headers: admin, payload: {} });
    expect(empty.statusCode).toBe(400);
    const asStaff = await app.inject({ method: 'PATCH', url: `/staff/${stack().staff2.id}`, headers: staff, payload: { isActive: false } });
    expect(asStaff.statusCode).toBe(403);
  });
});
