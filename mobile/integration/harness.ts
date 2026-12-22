import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { MyRoomsResponse } from '@cpm/shared';
import { SessionManager, type SessionState } from '@/features/auth/session-manager';
import { MemoryTokenStorage } from '@/features/auth/token-storage';
import { captureScan, confirmScan } from '@/features/scan/capture';
import { SyncEngine } from '@/features/sync/engine';
import { MemoryKeyValueStore, MemoryQueueStore } from '@/features/sync/memory-stores';
import type { QueueStore } from '@/features/sync/types';
import { ApiClient } from '@/lib/api/client';
import { createEndpoints } from '@/lib/api/endpoints';
import { ClockOffset } from '@/lib/clock';

const STATE = path.join(os.tmpdir(), 'cpm-mobile-integration.json');

export function apiBase(): string {
  return (JSON.parse(fs.readFileSync(STATE, 'utf8')) as { base: string }).base;
}

/**
 * The network between the app and the real API. Only this is controlled by the tests:
 * - offline: requests fail as if there were no connection;
 * - loseNextResponse: the request reaches the server and is processed, but the answer is lost.
 */
export class Network {
  offline = false;
  loseNextResponse = false;
  /** Paths (substring) whose next request fails as if the connection dropped. */
  readonly failOnce = new Set<string>();
  readonly requests: string[] = [];

  readonly fetch: typeof fetch = async (input, init) => {
    const url = String(input);
    if (this.offline) throw new TypeError('Network request failed');
    for (const pattern of this.failOnce) {
      if (url.includes(pattern)) {
        this.failOnce.delete(pattern);
        throw new TypeError('Network request failed');
      }
    }
    this.requests.push(`${init?.method ?? 'GET'} ${new URL(url).pathname}`);
    const response = await fetch(input, init);
    if (this.loseNextResponse) {
      this.loseNextResponse = false;
      await response.arrayBuffer();
      throw new TypeError('Connection reset after the request was sent');
    }
    return response;
  };
}

/**
 * The app's own objects (session, client, queue, engine), wired like services.tsx but in Node.
 * Pass the queue and the token storage of a previous launch to simulate a restart: the queue is a
 * SQLite file (as on the phone), the token storage plays SecureStore, which survives restarts.
 */
export function createApp(network = new Network(), launch: { queue?: QueueStore; storage?: MemoryTokenStorage } = {}) {
  const storage = launch.storage ?? new MemoryTokenStorage();
  const states: SessionState[] = [];
  const session = new SessionManager({ storage, onState: (state) => states.push(state) });
  const clock = new ClockOffset(new MemoryKeyValueStore());
  const client = new ApiClient({ baseUrl: apiBase(), session, fetchImpl: network.fetch, onServerTime: (s, r) => { clock.observe(s, r); } });
  const endpoints = createEndpoints(client);
  session.attach(endpoints);
  const queue = launch.queue ?? new MemoryQueueStore();
  const removedPhotos: string[] = [];
  const engine = new SyncEngine({
    queue,
    currentUserId: () => session.userId,
    // Like the app: the file is deleted from disk.
    photos: { remove: (photo) => { removedPhotos.push(photo); fs.rmSync(photo, { force: true }); return Promise.resolve(); } },
    api: {
      syncScans: (scans) => endpoints.syncScans(scans),
      uploadPhoto: async (scanId, photoPath) => {
        // Same rule as services.tsx: a missing file fails the photo instead of being retried forever.
        if (!fs.existsSync(photoPath)) throw new Error('The photo file is no longer on the device');
        // In Node a Blob plays the part of { uri, name, type } on the phone.
        await endpoints.uploadPhoto(scanId, new Blob([fs.readFileSync(photoPath)], { type: 'image/jpeg' }));
      },
    },
  });
  return { storage, states, session, clock, client, endpoints, queue, engine, network, removedPhotos };
}

export type App = ReturnType<typeof createApp>;

let cachedAdminToken: string | null = null;

/** One admin sign-in per test file (the API limits logins per email). Used only to read tokens and check results. */
export async function adminToken(): Promise<string> {
  if (cachedAdminToken) return cachedAdminToken;
  const response = await fetch(`${apiBase()}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'admin@cleaningplan.test', password: 'Admin-Demo-2026' }),
  });
  cachedAdminToken = ((await response.json()) as { accessToken: string }).accessToken;
  return cachedAdminToken;
}

export async function adminGet<T>(pathname: string): Promise<T> {
  const response = await fetch(`${apiBase()}${pathname}`, { headers: { authorization: `Bearer ${await adminToken()}` } });
  if (!response.ok) throw new Error(`admin GET ${pathname} failed: ${response.status}`);
  return (await response.json()) as T;
}

export const sha256Hex = (text: string): Promise<string> => Promise.resolve(createHash('sha256').update(text).digest('hex'));

/** Scan + confirm, exactly as the Scan and Checklist screens do. */
export async function scanRoom(
  app: App,
  token: string,
  rooms: MyRoomsResponse | null,
  extras: { checklist?: boolean; photoPath?: string | null } = {},
) {
  const userId = app.session.userId;
  if (!userId) throw new Error('not signed in');
  const { item } = await captureScan(token, {
    queue: app.queue,
    userId,
    clockOffsetMs: app.clock.get(),
    rooms,
    uuid: () => randomUUID(),
    sha256Hex,
    now: () => new Date(Date.now() + 2_000),
  });
  await confirmScan(app.queue, item.scanId, {
    checklist: extras.checklist && rooms ? rooms.checklistTemplate.map((entry) => ({ key: entry.key, label: entry.label, checked: true })) : null,
    photoPath: extras.photoPath ?? null,
  });
  return item.scanId;
}

/** A tiny valid JPEG on disk (the API checks magic bytes). */
export function jpegFile(): string {
  const file = path.join(os.tmpdir(), `cpm-${randomUUID()}.jpg`);
  fs.writeFileSync(
    file,
    Buffer.from(
      '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
      'base64',
    ),
  );
  return file;
}

export function notAnImageFile(): string {
  const file = path.join(os.tmpdir(), `cpm-${randomUUID()}.jpg`);
  fs.writeFileSync(file, '<svg xmlns="http://www.w3.org/2000/svg"/>');
  return file;
}
