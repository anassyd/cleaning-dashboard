import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { MyRoomsResponse, Scan } from '@cpm/shared';
import { MemoryTokenStorage } from '@/features/auth/token-storage';
import { attachDraftPhoto, captureScan, confirmScan } from '@/features/scan/capture';
import { DRAFT_RECOVERY_MS } from '@/features/sync/engine';
import { NodeSqliteDatabase } from '@/features/sync/node-sqlite';
import { SqliteQueueStore, migrate } from '@/features/sync/sqlite-stores';
import { Network, adminGet, createApp, jpegFile, scanRoom, sha256Hex, type App } from './harness';

/**
 * The SQLite queue (the same SQL as on the phone, on a real SQLite database file) with the app's own
 * session, API client and sync engine, against the REAL API and the local Supabase stack.
 * A "restart" closes the database without cleanup, then opens the same file with brand-new objects;
 * the session comes back from the token storage (SecureStore on the phone), without a new login.
 * Uses staff 2 and one login only (the API allows 5 logins a minute per email).
 */

const DB_FILE = path.join(os.tmpdir(), `cpm-mobile-it-${randomUUID()}.db`);
const storage = new MemoryTokenStorage();
let db: NodeSqliteDatabase | null = null;
let rooms: MyRoomsResponse;
let token: string;

/** Starts the app on the queue file, like _layout.tsx: migrate, recover, restore the session. */
async function launch(network = new Network()): Promise<App & { db: NodeSqliteDatabase }> {
  const opened = new NodeSqliteDatabase(DB_FILE);
  await migrate(opened);
  db = opened;
  const app = createApp(network, { queue: new SqliteQueueStore(opened), storage });
  await app.engine.recover();
  await app.session.restore();
  return { ...app, db: opened };
}

/** The OS kills the app: no cleanup, no sync, the connection just goes away. */
function kill(): void {
  db?.close();
  db = null;
}

async function serverCopies(app: App, scanId: string): Promise<Scan[]> {
  return (await app.endpoints.myScans(1, 100)).items.filter((scan) => scan.id === scanId);
}

beforeAll(async () => {
  const first = await launch();
  await first.session.login('staff2@cleaningplan.test', 'Staff-Demo-2026');
  rooms = await first.endpoints.myRooms();
  const match = rooms.items.find((item) => /^Room [12]0[1-6]$/.test(item.room.name) && item.room.name !== 'Room 105');
  if (!match) throw new Error('No seeded room for staff 2. Run npm run db:reset -w backend.');
  token = (await adminGet<{ qrToken: string }>(`/rooms/${match.room.id}`)).qrToken;
  kill();
});

afterAll(() => {
  kill();
  for (const file of [DB_FILE, `${DB_FILE}-wal`, `${DB_FILE}-shm`]) fs.rmSync(file, { force: true });
});

describe('SQLite queue against the real API (staff 2)', () => {
  it('offline scan → app killed → relaunched still offline → back online: exactly one scan on the server', async () => {
    const offline = new Network();
    offline.offline = true;
    const a = await launch(offline);
    expect(a.session.userId).not.toBeNull(); // restored from storage, no network needed
    const scanId = await scanRoom(a, token, rooms);
    await a.engine.run();
    expect(await a.queue.get(scanId)).toMatchObject({ status: 'pending', lastErrorCode: 'NETWORK_ERROR' });
    kill();

    const b = await launch(offline);
    expect(await b.queue.get(scanId)).toMatchObject({ status: 'pending' });
    kill();

    const c = await launch();
    await c.engine.syncNow();
    expect(await c.queue.get(scanId)).toMatchObject({ status: 'synced', serverResult: 'created', qrToken: '' });
    expect(await serverCopies(c, scanId)).toHaveLength(1);
    kill();
  });

  it('the server stores the scan but the answer is lost, then the app is killed: the relaunch resends the same scanId → duplicate, one row', async () => {
    const network = new Network();
    const a = await launch(network);
    const scanId = await scanRoom(a, token, rooms);
    network.loseNextResponse = true;
    await a.engine.run();
    expect(await a.queue.get(scanId)).toMatchObject({ status: 'pending' });
    kill();

    const b = await launch();
    await b.engine.syncNow();
    expect(await b.queue.get(scanId)).toMatchObject({ status: 'synced', serverResult: 'duplicate' });
    expect(await serverCopies(b, scanId)).toHaveLength(1);
    kill();
  });

  it('killed while the batch was "syncing": the relaunch recovers it and the server keeps one scan', async () => {
    const a = await launch();
    const scanId = await scanRoom(a, token, rooms);
    // The request reached the server (it stored the scan) and the app died before saving the answer.
    await a.endpoints.syncScans([{ scanId, qrToken: token, scannedAt: (await a.queue.get(scanId))?.scannedAt ?? '' }]);
    await a.queue.update(scanId, { status: 'syncing' });
    kill();

    const b = await launch();
    expect(await b.queue.get(scanId)).toMatchObject({ status: 'pending' });
    await b.engine.run();
    expect(await b.queue.get(scanId)).toMatchObject({ status: 'synced', serverResult: 'duplicate' });
    expect(await serverCopies(b, scanId)).toHaveLength(1);
    kill();
  });

  it('killed on the checklist step after taking a photo: the draft is recovered 10 min later with its photo; scan and photo reach the server', async () => {
    const a = await launch();
    const userId = a.session.userId ?? '';
    const capturedAt = Date.now();
    const { item } = await captureScan(token, {
      queue: a.queue,
      userId,
      clockOffsetMs: a.clock.get(),
      rooms,
      uuid: () => randomUUID(),
      sha256Hex,
      now: () => new Date(capturedAt),
    });
    const photo = jpegFile();
    await attachDraftPhoto(a.queue, item.scanId, photo);
    await a.engine.run();
    expect(await serverCopies(a, item.scanId)).toHaveLength(0); // drafts are never sent
    kill();

    // The app's 10-minute rule, applied by moving the draft's creation time back (the server time can't be moved).
    const b = await launch();
    await b.queue.recover(capturedAt + 1);
    expect(DRAFT_RECOVERY_MS).toBe(600_000);
    expect(await b.queue.get(item.scanId)).toMatchObject({ status: 'pending', photoPath: photo });
    const report = await b.engine.run();
    expect(report).toMatchObject({ created: 1, photosUploaded: 1 });
    const [stored] = await serverCopies(b, item.scanId);
    expect(stored?.photoUrl).toMatch(/^http/);
    expect(fs.existsSync(photo)).toBe(false);
    kill();
  });

  it('saving the checklist fails on the device: the scan stays a draft (nothing sent, nothing lost), and the retry sends it with its checklist', async () => {
    const a = await launch();
    const { item } = await captureScan(token, {
      queue: a.queue,
      userId: a.session.userId ?? '',
      clockOffsetMs: a.clock.get(),
      rooms,
      uuid: () => randomUUID(),
      sha256Hex,
      now: () => new Date(Date.now() + 1_000),
    });
    const checklist = rooms.checklistTemplate.map((entry) => ({ key: entry.key, label: entry.label, checked: true }));
    a.db.faults.failNextWrite = true;
    await expect(confirmScan(a.queue, item.scanId, { checklist, photoPath: null })).rejects.toThrow('injected storage failure');
    await a.engine.run();
    expect(await a.queue.get(item.scanId)).toMatchObject({ status: 'draft' });
    expect(await serverCopies(a, item.scanId)).toHaveLength(0);

    await confirmScan(a.queue, item.scanId, { checklist, photoPath: null });
    await a.engine.run();
    const [stored] = await serverCopies(a, item.scanId);
    expect(stored?.checklist).toEqual(checklist);
    expect(stored?.checklistVersion).toBe(rooms.checklistVersion);
    kill();
  });

  it('the local photo survives failed uploads and a restart, and is deleted only after the real upload succeeds', async () => {
    const network = new Network();
    const a = await launch(network);
    const photo = jpegFile();
    const scanId = await scanRoom(a, token, rooms, { photoPath: photo });
    network.failOnce.add(`/scans/${scanId}/photo`);
    const first = await a.engine.run();
    expect(first).toMatchObject({ created: 1, photosUploaded: 0, stopped: 'offline' });
    expect(await a.queue.get(scanId)).toMatchObject({ status: 'synced', photoStatus: 'pending', photoPath: photo });
    expect(fs.existsSync(photo)).toBe(true);
    kill();

    const b = await launch();
    expect(fs.existsSync(photo)).toBe(true);
    await b.engine.syncNow();
    expect(await b.queue.get(scanId)).toMatchObject({ photoStatus: 'uploaded', photoPath: null });
    expect(fs.existsSync(photo)).toBe(false);
    const [stored] = await serverCopies(b, scanId);
    expect(stored?.photoUrl).toMatch(/^http/);
    kill();
  });

  it('a photo file that disappeared is marked failed (not retried forever); the scan still counts', async () => {
    const a = await launch();
    const photo = jpegFile();
    const scanId = await scanRoom(a, token, rooms, { photoPath: photo });
    fs.rmSync(photo);
    const report = await a.engine.run();
    expect(report.created).toBe(1);
    expect(await a.queue.get(scanId)).toMatchObject({ status: 'synced', photoStatus: 'failed', lastErrorCode: 'PHOTO_UNREADABLE' });
    expect(await serverCopies(a, scanId)).toHaveLength(1);
    kill();
  });

  it('after all of the above, nothing on the device is left in a transient state', async () => {
    const a = await launch();
    await a.engine.run();
    const stuck = a.db.query<{ n: number }>(`SELECT COUNT(*) AS n FROM scan_queue WHERE status IN ('syncing', 'draft') OR photo_status = 'uploading'`);
    expect(stuck[0]?.n).toBe(0);
    kill();
  });
});
