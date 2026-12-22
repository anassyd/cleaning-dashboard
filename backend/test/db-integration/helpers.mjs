// Helpers for the database integration tests (local Supabase stack only, no dependencies).
// URLs and keys are read from `supabase status` at run time. They are never stored in the repo.
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function readStatus() {
  const out = execSync('npx supabase status -o env', { cwd: backendDir, encoding: 'utf8' });
  const env = {};
  for (const line of out.split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)="?(.*?)"?$/.exec(line.trim());
    if (m) env[m[1]] = m[2];
  }
  if (!env.API_URL || !env.ANON_KEY) {
    throw new Error('The local Supabase stack is not running. Run `npm run db:start -w backend` first.');
  }
  return env;
}

const status = readStatus();
// Local stack only. Refuse anything that is not a loopback address.
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?/.test(status.API_URL)) {
  throw new Error(`Refusing to run against a non-local API URL: ${status.API_URL}`);
}

export const API = status.API_URL;
export const ANON = status.ANON_KEY;
export { randomUUID };

export async function signIn(email, password) {
  const res = await fetch(`${API}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: ANON, 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const body = await res.json();
  if (!res.ok || !body.access_token) throw new Error(`Sign-in failed for ${email}: ${res.status}`);
  return { token: body.access_token, id: body.user.id };
}

export function rest(token, resource, init = {}) {
  return fetch(`${API}/rest/v1/${resource}`, {
    ...init,
    headers: {
      apikey: ANON,
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      'content-type': 'application/json',
      ...(init.headers ?? {}),
    },
  });
}

export function rpc(token, fn, args = {}) {
  return rest(token, `rpc/${fn}`, { method: 'POST', body: JSON.stringify(args) });
}

export function storage(token, resource, init = {}) {
  return fetch(`${API}/storage/v1/${resource}`, {
    ...init,
    headers: {
      apikey: ANON,
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(init.headers ?? {}),
    },
  });
}

/** Signs in the seeded accounts and finds a room that staff 1 is scheduled for today, plus its token. */
export async function setup() {
  const admin = await signIn('admin@cleaningplan.test', 'Admin-Demo-2026');
  const staff1 = await signIn('staff@cleaningplan.test', 'Staff-Demo-2026');
  const staff2 = await signIn('staff2@cleaningplan.test', 'Staff-Demo-2026');

  const mine = await (await rpc(staff1.token, 'get_my_rooms')).json();
  // A seeded room (its token has been valid for days), not one created by other tests and not Room 105,
  // whose QR the seed rotated two days ago.
  const seeded = mine.items.find((item) => /^Room [12]0[1-6]$/.test(item.room.name) && item.room.name !== 'Room 105');
  if (!seeded) throw new Error('No seeded room for staff 1. Run npm run db:reset.');
  const roomId = seeded.room.id;
  const rooms = await (await rest(admin.token, `rooms?id=eq.${roomId}&select=qr_token`)).json();
  return { admin, staff1, staff2, roomId, token: rooms[0].qr_token };
}

export function recordScan(user, token, scanId, minutesAgo = 5) {
  return rpc(user.token, 'record_scan', {
    p_scan_id: scanId,
    p_qr_token: token,
    p_scanned_at: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
    p_checklist: null,
    p_client_clock_offset_ms: null,
  });
}

// A tiny JPEG. The bucket checks the declared type and size, not the pixels.
export const JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
  'base64',
);
